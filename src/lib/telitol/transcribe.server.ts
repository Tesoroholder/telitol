import { env } from "@/lib/env.server";
import { readBlob } from "@/lib/telitol/blob.server";
import { MAX_AI_MEDIA_BYTES } from "@/lib/telitol/attachments";

/**
 * Speech to text for audio and video sent to TeliTol AI. Groq's Whisper is
 * tried first (it can fetch the file from its link), then OpenAI's, which
 * needs the bytes. Returns the transcript, or "" if nothing could be heard.
 * Throws with a readable message when no provider is set up or all fail.
 */
type SttProvider = {
  name: string;
  key: string | undefined;
  endpoint: string;
  model: string;
  byUrl: boolean;
};

function providers(): SttProvider[] {
  return [
    {
      name: "groq",
      key: env("GROQ_API_KEY"),
      endpoint: "https://api.groq.com/openai/v1/audio/transcriptions",
      model: env("GROQ_TRANSCRIBE_MODEL") ?? "whisper-large-v3-turbo",
      byUrl: true,
    },
    {
      name: "openai",
      key: env("OPENAI_API_KEY"),
      endpoint: "https://api.openai.com/v1/audio/transcriptions",
      model: env("OPENAI_TRANSCRIBE_MODEL") ?? "whisper-1",
      byUrl: false,
    },
  ].filter((p) => Boolean(p.key));
}

async function request(provider: SttProvider, form: FormData): Promise<string | null> {
  const res = await fetch(provider.endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${provider.key}` },
    body: form,
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) {
    console.error(`[stt] ${provider.name} returned ${res.status}:`, (await res.text().catch(() => "")).slice(0, 300));
    return null;
  }
  const body = (await res.json()) as { text?: string };
  return typeof body.text === "string" ? body.text.trim() : "";
}

export async function transcribe(
  url: string,
  name: string,
  contentType: string,
): Promise<string> {
  const list = providers();
  if (list.length === 0)
    throw new Error("TeliTol AI can't listen to audio or video yet. Add GROQ_API_KEY to the server environment.");
  let bytes: Uint8Array | null = null;
  for (const provider of list) {
    try {
      const base = () => {
        const form = new FormData();
        form.append("model", provider.model);
        form.append("response_format", "json");
        form.append("temperature", "0");
        return form;
      };
      if (provider.byUrl) {
        const form = base();
        form.append("url", url);
        const text = await request(provider, form);
        if (text !== null) return text;
      }
      bytes ??= await readBlob(url, MAX_AI_MEDIA_BYTES);
      const form = base();
      form.append("file", new Blob([bytes as BlobPart], { type: contentType }), name);
      const text = await request(provider, form);
      if (text !== null) return text;
    } catch (error) {
      console.error(`[stt] ${provider.name} failed:`, error instanceof Error ? error.message : "unknown");
    }
  }
  throw new Error("TeliTol AI couldn't listen to that file just now. Try again in a moment.");
}
