import { useEffect, useState, type FormEvent } from "react";
import { MessageSquare, ThumbsUp, X } from "lucide-react";
import { useSelector } from "react-redux";
import { callActions } from "../../call/engine.ts";
import type { ClassroomQuestion, QuestionAction } from "../../call/questions.ts";
import type { RootState } from "../../store/index.ts";

export default function QuestionPanel({ moderator, onClose }: { moderator: boolean; onClose: () => void }) {
  const questions = useSelector((state: RootState) => state.call.questions);
  const votes = useSelector((state: RootState) => state.call.questionVotes);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void callActions.questions({ action: "list" }).catch((failure: unknown) => {
      if (active) setError(failure instanceof Error ? failure.message : "Couldn’t load questions.");
    });
    return () => { active = false; };
  }, []);

  const run = async (action: QuestionAction) => {
    setBusy(true);
    setError("");
    try {
      await callActions.questions(action);
      if (action.action === "ask") setText("");
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn’t update the question.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const sorted = Object.values(questions).sort((a, b) => Number(!!a.answer) - Number(!!b.answer) || b.votes - a.votes || a.createdAt - b.createdAt);

  return (
    <aside className="flex h-full flex-col overflow-hidden rounded-panel border border-line bg-surface">
      <header className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="flex items-center gap-2 font-display font-bold"><MessageSquare size={18} aria-hidden="true" /> Q&amp;A</h2>
        <button type="button" aria-label="Close Q&A" onClick={onClose} className="rounded-lg p-2 hover:bg-hover"><X size={18} aria-hidden="true" /></button>
      </header>
      <div className="slim-scroll flex-1 space-y-3 overflow-y-auto p-4">
        {sorted.length ? sorted.map((question) => (
          <QuestionItem key={question.id} question={question} selected={!!votes[question.id]} run={run} busy={busy} moderator={moderator} />
        )) : <p className="text-sm text-muted">No questions yet.</p>}
      </div>
      <form className="space-y-2 border-t border-line p-4" onSubmit={(event) => { event.preventDefault(); if (text.trim() && !busy) void run({ action: "ask", text }); }}>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <label className="block text-sm font-semibold">Ask a question
          <textarea value={text} onChange={(event) => setText(event.target.value)} maxLength={600} rows={2} className="ui-field mt-1" />
        </label>
        <button type="submit" className="ui-button ui-button-primary w-full" disabled={busy || !text.trim()}>Post question</button>
      </form>
    </aside>
  );
}

function QuestionItem({ question, selected, run, busy, moderator }: {
  question: ClassroomQuestion;
  selected: boolean;
  run: (action: QuestionAction) => Promise<boolean>;
  busy: boolean;
  moderator: boolean;
}) {
  const [answer, setAnswer] = useState("");
  const [replying, setReplying] = useState(false);
  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (answer.trim() && await run({ action: "answer", id: question.id, text: answer })) {
      setReplying(false);
      setAnswer("");
    }
  };
  return (
    <article className="space-y-2 rounded-xl border border-line bg-canvas p-3 text-sm">
      <p className="break-words text-xs font-semibold text-muted">{question.author}</p>
      <p className="whitespace-pre-wrap break-words font-semibold">{question.text}</p>
      {question.answer && <p className="whitespace-pre-wrap break-words rounded-lg bg-soft p-2 text-secondary"><strong>Answer</strong><br />{question.answer}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={selected} disabled={busy || !!question.answer} onClick={() => void run({ action: "vote", id: question.id, selected: !selected })} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs hover:bg-soft aria-pressed:text-accent-text">
          <ThumbsUp size={14} aria-hidden="true" /> {question.votes} {question.votes === 1 ? "vote" : "votes"}
        </button>
        {moderator && (
          <>
            <button type="button" disabled={busy} onClick={() => { setAnswer(question.answer ?? ""); setReplying(!replying); }} className="rounded-lg px-2 py-1.5 text-xs font-semibold hover:bg-soft">{replying ? "Cancel" : question.answer ? "Edit answer" : "Answer"}</button>
            <button type="button" disabled={busy} onClick={() => { if (window.confirm("Remove this question from the classroom?")) void run({ action: "remove", id: question.id }); }} className="rounded-lg px-2 py-1.5 text-xs text-danger hover:bg-soft">Remove</button>
          </>
        )}
      </div>
      {replying && (
        <form onSubmit={(event) => void send(event)} className="space-y-2">
          <label className="block text-xs font-semibold">Your answer<textarea value={answer} onChange={(event) => setAnswer(event.target.value)} maxLength={600} className="ui-field mt-1" /></label>
          <button type="submit" disabled={busy || !answer.trim()} className="ui-button ui-button-primary">Post answer</button>
        </form>
      )}
    </article>
  );
}
