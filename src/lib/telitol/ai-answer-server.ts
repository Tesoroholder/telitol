import { createServerFn } from "@tanstack/react-start";
import { getSql, type Sql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { complete, type ContentPart } from "@/lib/telitol/ai-providers";
import {
  FILE_TYPES,
  MAX_AI_BYTES,
  MAX_AI_MEDIA_BYTES,
} from "@/lib/telitol/attachments";
import { readBlob } from "@/lib/telitol/blob.server";
import { extractText, MAX_DOC_CHARS } from "@/lib/telitol/doc-text";
import { MAX_IMAGE_BYTES, sniffImage } from "@/lib/telitol/images";
import { allowAction } from "@/lib/telitol/rate-limit";
import { suspensionMessage } from "@/lib/telitol/moderation";
import { AI_SYSTEM, CRISIS, CRISIS_REPLY, withDocument } from "@/lib/telitol/server";
import type { AiAnswer } from "@/lib/telitol/shared";
import { transcribe } from "@/lib/telitol/transcribe.server";

type Err = { ok: false; error: string };

const PUBLIC_ANSWER = `
You are now writing TeliTol AI's public answer to a question a member posted in "Ask a person". Other members will read it beside people's answers.
- Answer the question directly, using the attached photos, documents, audio and video where they matter. Say what you found in them.
- If an attachment couldn't be read, say so briefly instead of guessing what it holds.
- If the question asks for lived experience, give useful general perspective in a few lines and say that members' own experiences will add what you can't.
- Keep it under 300 words, in plain language, with short paragraphs or a short list. No heading.`;

type QuestionFile = {
  id: number;
  url: string;
  name: string;
  kind: string;
  content_type: string;
  bytes: number;
  extracted_text: string | null;
};

/** Text of a question's file for the AI: stored if read before, else read (and stored) now. */
async function textOf(sql: Sql, file: QuestionFile): Promise<string | null> {
  if (file.extracted_text) return file.extracted_text;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const type = FILE_TYPES[ext];
  if (!type) return null;
  let text = "";
  try {
    if (type.readable && file.bytes <= MAX_AI_BYTES) {
      text = await extractText(ext, await readBlob(file.url, MAX_AI_BYTES));
    } else if (type.transcribable && file.bytes <= MAX_AI_MEDIA_BYTES) {
      const heard = await transcribe(file.url, file.name, file.content_type);
      if (heard.length >= 2)
        text = `Transcript of what is said in this ${type.kind} (speech-to-text, may have small errors):\n${heard.slice(0, MAX_DOC_CHARS)}`;
    }
  } catch {
    return null;
  }
  if (text.length < 20) return null;
  await sql`update attachments set extracted_text = ${text} where id = ${file.id}`;
  return text;
}

/**
 * Ask TeliTol AI to answer a question in Ask a person. The AI reads the
 * question, looks at its photos and reads or listens to its files. One answer
 * is kept per question and shown to everyone; editing the question clears it.
 */
export const answerQuestionWithAi = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { questionId?: number }) => ({ questionId: Number(input?.questionId) }))
  .handler(async ({ context, data }): Promise<{ ok: true; answer: AiAnswer } | Err> => {
    if (!Number.isInteger(data.questionId) || data.questionId <= 0)
      return { ok: false, error: "That question is missing." };
    const sql = await getSql();
    const read = async () => {
      const rows = await sql<{ content: string; created_at: string }>`
        select content,
               to_char(created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at
        from question_ai_answers where question_id = ${data.questionId}
      `;
      return rows[0] ? { content: rows[0].content, createdAt: rows[0].created_at } : null;
    };
    const existing = await read();
    if (existing) return { ok: true, answer: existing };

    const found = await sql<{ title: string; body: string; category: string; kind: string }>`
      select title, body, category, kind from questions
      where id = ${data.questionId} and hidden_at is null
    `;
    const question = found[0];
    if (!question) return { ok: false, error: "That question isn't available." };
    const suspended = await suspensionMessage(sql, context.userId);
    if (suspended) return { ok: false, error: suspended };
    if (!(await allowAction(sql, "ai", context.userId)))
      return { ok: false, error: "You've asked AI a lot this hour. Try again a little later." };

    let content: string;
    if (CRISIS.test(`${question.title}\n${question.body}`)) {
      content = CRISIS_REPLY;
    } else {
      const files = await sql<QuestionFile>`
        select f.id, f.url, f.name, f.kind, f.content_type, f.bytes, f.extracted_text
        from question_attachments qa join attachments f on f.id = qa.attachment_id
        where qa.question_id = ${data.questionId}
        order by qa.position
      `;
      const photos = await sql<{ url: string }>`
        select i.url from question_images qi join images i on i.id = qi.image_id
        where qi.question_id = ${data.questionId}
        order by qi.position
      `;

      let text = `Question (${question.kind}, ${question.category}): ${question.title}\n\n${question.body}`;
      const unread: string[] = [];
      for (const file of files) {
        const fileText = await textOf(sql, file);
        if (fileText) text = withDocument(text, file.name, fileText, 8000);
        else unread.push(file.name);
      }
      if (unread.length > 0)
        text += `\n\nThese attached files couldn't be read: ${unread.join(", ")}.`;

      const images: ContentPart[] = [];
      for (const photo of photos) {
        try {
          const bytes = await readBlob(photo.url, MAX_IMAGE_BYTES);
          const kind = sniffImage(bytes);
          if (kind)
            images.push({
              type: "image_url",
              image_url: { url: `data:${kind.contentType};base64,${Buffer.from(bytes).toString("base64")}` },
            });
        } catch {
          // A photo that can't be fetched is simply left out.
        }
      }
      if (photos.length > 0)
        text += `\n\nThe question has ${photos.length} photo${photos.length === 1 ? "" : "s"}${images.length < photos.length ? `; ${photos.length - images.length} couldn't be opened` : ""}.`;

      const completed = await complete(
        [
          { role: "system", content: `${AI_SYSTEM}\n${PUBLIC_ANSWER}` },
          {
            role: "user",
            content: images.length > 0 ? [{ type: "text", text }, ...images] : text,
          },
        ],
        { vision: images.length > 0 },
      );
      if (!completed.ok) return completed;
      content = completed.text;
    }

    // Two people can ask at once: the first answer stored wins.
    await sql`
      insert into question_ai_answers (question_id, content)
      values (${data.questionId}, ${content})
      on conflict (question_id) do nothing
    `;
    const stored = await read();
    return stored ? { ok: true, answer: stored } : { ok: false, error: "Couldn't save the AI answer." };
  });
