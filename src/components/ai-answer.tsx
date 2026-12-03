import { useState } from "react";
import { ErrorNote } from "@/components/fields";
import { answerQuestionWithAi } from "@/lib/telitol/ai-answer-server";
import type { AiAnswer } from "@/lib/telitol/shared";

/**
 * TeliTol AI's answer to a question: shown when there is one, otherwise a
 * button anyone can tap to have the AI read the question and its attachments.
 */
export function AiAnswerCard({
  questionId,
  answer,
  onAnswer,
  hasAttachments,
}: {
  questionId: number;
  answer: AiAnswer | null;
  onAnswer: (answer: AiAnswer) => void;
  hasAttachments: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function ask() {
    setPending(true);
    setError("");
    try {
      const result = await answerQuestionWithAi({ data: { questionId } });
      if (result.ok) onAnswer(result.answer);
      else setError(result.error);
    } catch {
      setError("AI couldn't answer just now. Try again.");
    } finally {
      setPending(false);
    }
  }

  if (answer) {
    return (
      <section className="space-y-2 rounded-3xl border border-green/40 bg-mint/40 p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-green-deep">
          TeliTol AI's answer
        </p>
        <p className="whitespace-pre-wrap text-base">{answer.content}</p>
        <p className="text-xs text-muted">
          AI can be wrong. Check anything important, and read members' answers below.
        </p>
      </section>
    );
  }

  return (
    <section className="space-y-2 rounded-3xl border border-line bg-card p-4">
      <button
        type="button"
        onClick={() => void ask()}
        disabled={pending}
        className="inline-flex h-11 items-center gap-2 rounded-full bg-green px-5 text-sm font-semibold text-on-green disabled:opacity-60"
      >
        {pending ? "AI is reading…" : "Get an AI answer"}
      </button>
      <p className="text-xs text-muted">
        {pending
          ? hasAttachments
            ? "Reading the question and its attachments. Audio and video can take a minute."
            : "Reading the question…"
          : hasAttachments
            ? "TeliTol AI reads the question and looks at its photos, documents, audio and video."
            : "TeliTol AI reads the question and answers it. Everyone sees the answer."}
      </p>
      <ErrorNote message={error} />
    </section>
  );
}
