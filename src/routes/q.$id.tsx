import { useEffect, useState } from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCurrentUser } from "@/lib/auth/use-current-user";
import {
  AreaField,
  ErrorNote,
  PrimaryButton,
  SecondaryButton,
} from "@/components/fields";
import {
  acceptAnswer,
  createAnswer,
  deleteQuestion,
  getQuestion,
  updateQuestion,
  voteHelpful,
} from "@/lib/telitol/server";
import { QuestionForm, type QuestionDraft } from "@/components/question-form";
import { Avatar, PhotoGallery, PhotoPicker } from "@/components/photos";
import { AttachmentList, AttachmentPicker } from "@/components/attachments";
import { reportContent } from "@/lib/telitol/moderation-server";
import { ReportButton } from "@/components/report-button";
import { AiAnswerCard } from "@/components/ai-answer";
import {
  categoryLabel,
  formatWhen,
  isCategory,
  kindLabel,
  type AiAnswer,
  type AnswerCard,
  type QuestionCard,
  type UploadedAttachment,
  type UploadedImage,
} from "@/lib/telitol/shared";

export const Route = createFileRoute("/q/$id")({ component: QuestionPage });

function QuestionPage() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const user = useCurrentUser();
  const [question, setQuestion] = useState<QuestionCard | null>(null);
  const [answers, setAnswers] = useState<AnswerCard[]>([]);
  const [aiAnswer, setAiAnswer] = useState<AiAnswer | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState("");
  const [body, setBody] = useState("");
  const [answerImages, setAnswerImages] = useState<UploadedImage[]>([]);
  const [answerFiles, setAnswerFiles] = useState<UploadedAttachment[]>([]);
  const [pending, setPending] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let live = true;
    setQuestion(null);
    setMissing(false);
    setError("");
    void getQuestion({ data: { id: Number(id) } })
      .then((detail) => {
        if (!live) return;
        if (!detail) {
          setMissing(true);
          return;
        }
        setQuestion(detail.question);
        setAnswers(detail.answers);
        setAiAnswer(detail.aiAnswer);
        // Links from "Your questions" (#edit) and from posting (#posted).
        const hash = window.location.hash;
        if (hash === "#edit" && detail.question.isMine) setEditing(true);
        if (hash === "#posted")
          setNotice(
            "Your question is posted. Find it any time under You → Your questions, where you can also edit it.",
          );
      })
      .catch(() => {
        if (live) setError("Couldn't load this question.");
      });
    return () => {
      live = false;
    };
  }, [id]);

  async function onAnswer(event: React.FormEvent) {
    event.preventDefault();
    if (!question) return;
    setError("");
    setPending(true);
    try {
      const result = await createAnswer({
        data: {
          questionId: question.id,
          body,
          displayName: user?.displayName ?? "",
          imageIds: answerImages.map((image) => image.id),
          fileIds: answerFiles.map((file) => file.id),
        },
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const detail = await getQuestion({ data: { id: question.id } });
      if (detail) {
        setQuestion(detail.question);
        setAnswers(detail.answers);
      }
      setBody("");
      setAnswerImages([]);
      setAnswerFiles([]);
    } catch {
      setError("Couldn't post that answer.");
    } finally {
      setPending(false);
    }
  }

  async function onVote(answerId: number) {
    setError("");
    const result = await voteHelpful({ data: { answerId } }).catch(() => null);
    if (!result) {
      setError("Couldn't save that vote.");
      return;
    }
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setAnswers((current) =>
      current.map((answer) =>
        answer.id === answerId
          ? { ...answer, voted: true, helpful: result.helpful }
          : answer,
      ),
    );
  }

  async function onAccept(answerId: number) {
    setError("");
    const result = await acceptAnswer({ data: { answerId } }).catch(() => null);
    if (!result || !result.ok) {
      setError(
        result && !result.ok ? result.error : "Couldn't accept that answer.",
      );
      return;
    }
    setAnswers((current) =>
      current.map((answer) => ({ ...answer, isBest: answer.id === answerId })),
    );
  }

  async function onSaveEdit(draft: QuestionDraft) {
    if (!question) return { ok: false as const, error: "That question is missing." };
    const { images, files, ...fields } = draft;
    const result = await updateQuestion({
      data: {
        id: question.id,
        ...fields,
        imageIds: images.map((image) => image.id),
        fileIds: files.map((file) => file.id),
      },
    });
    if (!result.ok) return result;
    const detail = await getQuestion({ data: { id: question.id } });
    if (detail) {
      setQuestion(detail.question);
      setAnswers(detail.answers);
      setAiAnswer(detail.aiAnswer);
    }
    setEditing(false);
    setNotice("Your changes are saved.");
    return result;
  }

  async function onDelete() {
    if (!question) return;
    setPending(true);
    try {
      const result = await deleteQuestion({ data: { id: question.id } });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      await navigate({ to: "/" });
    } catch {
      setError("Couldn't delete that question.");
    } finally {
      setPending(false);
    }
  }

  if (error && !question && !missing)
    return <p className="text-sm font-medium">{error}</p>;
  if (missing) {
    return (
      <div className="rounded-3xl border border-line bg-card p-4">
        <p className="font-semibold">This question isn't here.</p>
        <Link
          to="/"
          className="mt-3 inline-flex text-sm font-semibold text-green"
        >
          Back home
        </Link>
      </div>
    );
  }
  if (!question)
    return (
      <div
        className="h-48 animate-pulse rounded-3xl bg-mint"
        aria-hidden="true"
      />
    );

  return (
    <div className="space-y-5">
      <Link to="/" className="text-sm font-semibold text-green">
        Back
      </Link>
      {notice ? (
        <p
          role="status"
          className="rounded-2xl border border-green bg-mint px-4 py-3 text-sm font-medium"
        >
          {notice}
        </p>
      ) : null}
      {question.isMine && question.hidden ? (
        <p className="rounded-2xl border border-line bg-card px-4 py-3 text-sm text-muted">
          This question is hidden while a moderator reviews a report. Only you
          can see it, and it can't be edited until the review is done.
        </p>
      ) : null}
      {editing ? (
        <section className="space-y-3 rounded-3xl border border-line bg-card p-4">
          <h1 className="text-lg font-semibold">Edit your question</h1>
          <p className="text-sm text-muted">
            Answers stay where they are. Readers will see that you edited it.
          </p>
          <QuestionForm
            initial={{
              title: question.title,
              body: question.body,
              category: isCategory(question.category) ? question.category : "",
              kind: question.kind,
              // Photos already on the question, kept unless removed.
              images: question.images.flatMap((image) =>
                image.id ? [{ ...image, id: image.id }] : [],
              ),
              files: question.files.flatMap((file) =>
                file.id ? [{ ...file, id: file.id }] : [],
              ),
            }}
            submitLabel="Save changes"
            pendingLabel="Saving…"
            onSubmit={onSaveEdit}
            extraActions={
              <SecondaryButton onClick={() => setEditing(false)}>
                Cancel
              </SecondaryButton>
            }
          />
        </section>
      ) : (
      <article className="space-y-3">
        <p className="text-sm text-muted">
          <span
            className={
              question.kind === "experience"
                ? "font-medium text-green"
                : "font-medium text-blue"
            }
          >
            {kindLabel(question.kind)}
          </span>
          <span> · {categoryLabel(question.category)}</span>
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">
          {question.title}
        </h1>
        <p className="whitespace-pre-wrap text-base">{question.body}</p>
        <PhotoGallery images={question.images} />
        <AttachmentList files={question.files} />
        <p className="flex flex-wrap items-center gap-x-1 text-sm text-muted">
          <Avatar url={question.authorAvatar} name={question.authorName} size={24} />
          <span className="font-medium text-ink">{question.authorName}</span>
          {question.reputation > 0 ? (
            <span className="tabular-nums"> · {question.reputation} pts</span>
          ) : null}
          <span> · {formatWhen(question.createdAt)}</span>
          {question.editedAt ? (
            <span title={`Edited ${formatWhen(question.editedAt)}`}> · Edited</span>
          ) : null}
        </p>
        {question.category === "health" ? (
          <p className="text-sm text-muted">
            Personal experiences only — not medical advice.
          </p>
        ) : null}
        {!question.isMine ? (
          <ReportButton
            label="Report question"
            onReport={(reason, details) =>
              reportContent({
                data: {
                  targetType: "question",
                  targetId: question.id,
                  reason,
                  details,
                },
              })
            }
          />
        ) : null}
        {question.isMine ? (
          <div>
            {confirmDelete ? (
              <div className="flex gap-2">
                <SecondaryButton
                  onClick={() => void onDelete()}
                  disabled={pending}
                >
                  Confirm delete
                </SecondaryButton>
                <SecondaryButton onClick={() => setConfirmDelete(false)}>
                  Keep it
                </SecondaryButton>
              </div>
            ) : (
              <div className="flex flex-wrap gap-4">
                {!question.hidden ? (
                  <button
                    type="button"
                    className="text-sm font-semibold text-green hover:underline"
                    onClick={() => {
                      setNotice("");
                      setEditing(true);
                    }}
                  >
                    Edit question
                  </button>
                ) : null}
                <button
                  type="button"
                  className="text-sm font-medium text-muted"
                  onClick={() => setConfirmDelete(true)}
                >
                  Delete question
                </button>
              </div>
            )}
          </div>
        ) : null}
      </article>
      )}

      {!question.hidden && !editing ? (
        <AiAnswerCard
          questionId={question.id}
          answer={aiAnswer}
          onAnswer={setAiAnswer}
          hasAttachments={question.images.length + question.files.length > 0}
        />
      ) : null}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">
          {answers.length} {answers.length === 1 ? "answer" : "answers"}
        </h2>
        {answers.length === 0 ? (
          <p className="text-sm text-muted">
            No answers yet. If you've lived this, say so.
          </p>
        ) : null}
        <ul className="space-y-3">
          {answers.map((answer) => (
            <li
              key={answer.id}
              className={`rounded-3xl border p-4 ${answer.isBest ? "border-green bg-mint" : "border-line bg-card"}`}
            >
              <div className="flex items-center justify-between gap-3">
                <p className="flex items-center gap-2 text-sm">
                  <Avatar url={answer.authorAvatar} name={answer.authorName} />
                  <span className="font-semibold">{answer.authorName}</span>
                  <span className="text-muted">
                    {" "}
                    · {formatWhen(answer.createdAt)}
                  </span>
                </p>
                {answer.isBest ? (
                  <span className="text-xs font-semibold text-green">
                    Best answer
                  </span>
                ) : null}
              </div>
              <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed">
                {answer.body}
              </p>
              {answer.images.length > 0 ? (
                <div className="mt-3">
                  <PhotoGallery images={answer.images} />
                </div>
              ) : null}
              {answer.files.length > 0 ? (
                <div className="mt-3">
                  <AttachmentList files={answer.files} />
                </div>
              ) : null}
              <div className="mt-4 flex flex-wrap gap-2">
                {answer.isMine ? (
                  <span className="text-sm text-muted">Your answer</span>
                ) : (
                  <SecondaryButton
                    className="h-10 px-4 text-sm"
                    disabled={answer.voted}
                    onClick={() => void onVote(answer.id)}
                  >
                    {answer.voted ? "Marked helpful" : "Helpful"} ·{" "}
                    <span className="tabular-nums">{answer.helpful}</span>
                  </SecondaryButton>
                )}
                {question.isMine && !answer.isBest ? (
                  <SecondaryButton
                    className="h-10 px-4 text-sm"
                    onClick={() => void onAccept(answer.id)}
                  >
                    Accept
                  </SecondaryButton>
                ) : null}
                {!answer.isMine ? (
                  <ReportButton
                    onReport={(reason, details) =>
                      reportContent({
                        data: {
                          targetType: "answer",
                          targetId: answer.id,
                          reason,
                          details,
                        },
                      })
                    }
                  />
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <form className="space-y-3" onSubmit={(event) => void onAnswer(event)}>
        <AreaField
          label="Your answer"
          value={body}
          maxLength={4000}
          onChange={(event) => setBody(event.target.value)}
          placeholder="What you lived, or what you know. Be specific."
        />
        <PhotoPicker
          purpose="answer"
          value={answerImages}
          onChange={setAnswerImages}
          max={2}
        />
        <AttachmentPicker
          purpose="answer"
          value={answerFiles}
          onChange={setAnswerFiles}
          max={2}
          photos={{ value: answerImages, onChange: setAnswerImages, max: 2 }}
          label="Attach a photo or document"
        />
        <ErrorNote message={question ? error : ""} />
        <PrimaryButton type="submit" disabled={pending}>
          {pending ? "Posting…" : "Post answer"}
        </PrimaryButton>
      </form>
    </div>
  );
}
