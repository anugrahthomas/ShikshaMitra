import { useEffect, useState } from "react";
import { BarChart3, X } from "lucide-react";
import type {
  ParticipationState,
  PollCreateOptions,
  PollView,
  SetParticipationPatch,
} from "../../call/protocol.ts";
import {
  formatPollRemaining,
  parsePollDurationMinutes,
  pollCorrectCount,
  toggleMultiSelection,
  voteIncludes,
} from "../../call/polls.ts";

export default function PollsPanel({
  polls,
  mySocketId,
  myVotes,
  canCreate,
  participation,
  isStudent,
  onCreate,
  onVote,
  onClosePoll,
  onSetParticipation,
  onClose,
}: {
  polls: PollView[];
  mySocketId: string;
  myVotes: Record<string, number | number[]>;
  canCreate: boolean;
  participation: ParticipationState;
  isStudent: boolean;
  onCreate: (
    question: string,
    options: string[],
    anonymous: boolean,
    opts: PollCreateOptions,
  ) => Promise<void>;
  onVote: (pollId: string, selection: number | number[]) => Promise<void>;
  onClosePoll: (pollId: string) => Promise<void>;
  onSetParticipation: (patch: SetParticipationPatch) => Promise<void>;
  onClose: () => void;
}) {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState<string[]>(["", ""]);
  const [anonymous, setAnonymous] = useState(false);
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [isQuiz, setIsQuiz] = useState(false);
  const [correctOptionIndex, setCorrectOptionIndex] = useState(0);
  const [durationText, setDurationText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const sorted = [...polls].sort((a, b) => b.createdAt - a.createdAt);

  // Countdown tick: re-render once a second while any open poll has a
  // time limit, mirroring BreakoutPanel; cleaned up when the last
  // timed poll closes or the panel unmounts. The remaining time
  // derives from endsAt in each view, so late joiners count down too.
  const [now, setNow] = useState(() => Date.now());
  const hasTimedOpenPoll = sorted.some(
    (p) => p.status === "open" && p.endsAt !== undefined,
  );
  useEffect(() => {
    if (!hasTimedOpenPoll) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [hasTimedOpenPoll]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : "that did not work");
    } finally {
      setBusy(false);
    }
  };

  const setOption = (index: number, value: string) => {
    setOptions(options.map((o, i) => (i === index ? value : o)));
  };

  const create = () => {
    const cleanOptions = options.map((o) => o.trim()).filter((o) => o.length > 0);
    const minutes = parsePollDurationMinutes(durationText);
    if (durationText.trim() !== "" && minutes === null) {
      setError("Time limit must be 1 to 60 minutes, or blank for no limit");
      return;
    }
    // The correct option is tracked against the form inputs; map it to
    // its index among the non-empty options actually sent.
    let correct: number | undefined = undefined;
    if (isQuiz) {
      const correctInput = options[correctOptionIndex];
      const correctText = correctInput ? correctInput.trim() : "";
      if (correctText === "") {
        setError("Pick a non-empty option as the correct answer");
        return;
      }
      correct = options
        .slice(0, correctOptionIndex)
        .filter((o) => o.trim().length > 0).length;
    }
    void run(async () => {
      await onCreate(question.trim(), cleanOptions, anonymous, {
        allowMultiple: !isQuiz && allowMultiple,
        durationSeconds: minutes === null ? undefined : minutes * 60,
        isQuiz,
        correctOptionIndex: correct,
      });
      setQuestion("");
      setOptions(["", ""]);
      setAnonymous(false);
      setAllowMultiple(false);
      setIsQuiz(false);
      setCorrectOptionIndex(0);
      setDurationText("");
    });
  };

  // Students lose voting while the teacher has poll voting paused;
  // moderators are never blocked by either participation flag.
  const votingPaused = isStudent && !participation.pollVotingEnabled;

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col overflow-hidden rounded-3xl border border-white/10 bg-zinc-950/70 shadow-2xl backdrop-blur-xl">
      <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold text-white">
          <BarChart3 className="h-4 w-4" /> Polls
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close polls"
          className="rounded-full p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="slim-scroll flex-1 space-y-4 overflow-y-auto px-4 py-3">
        {canCreate && (
          <div className="space-y-2 rounded-2xl border border-white/10 bg-white/5 p-3">
            <h3 className="text-sm font-bold text-white">Participation</h3>
            <label className="flex items-center gap-2 text-xs font-semibold text-zinc-300">
              <input
                type="checkbox"
                checked={participation.reactionsEnabled}
                disabled={busy}
                onChange={(e) => {
                  const checked = e.target.checked;
                  void run(() => onSetParticipation({ reactionsEnabled: checked }));
                }}
                className="accent-emerald-500"
              />
              Allow reactions
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold text-zinc-300">
              <input
                type="checkbox"
                checked={participation.pollVotingEnabled}
                disabled={busy}
                onChange={(e) => {
                  const checked = e.target.checked;
                  void run(() => onSetParticipation({ pollVotingEnabled: checked }));
                }}
                className="accent-emerald-500"
              />
              Allow poll voting
            </label>
            <p className="text-xs text-zinc-500">
              Paused items stay off for students only — moderators are never blocked.
            </p>
          </div>
        )}
        {canCreate && (
          <div className="space-y-2 rounded-2xl border border-white/10 bg-white/5 p-3">
            <h3 className="text-sm font-bold text-white">New poll</h3>
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask a question…"
              maxLength={200}
              className="w-full rounded-xl border border-white/10 bg-zinc-800 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
            />
            {options.map((option, i) => (
              <div key={i} className="flex items-center gap-2">
                {isQuiz && (
                  <input
                    type="radio"
                    name="correct-option"
                    checked={correctOptionIndex === i}
                    disabled={busy}
                    onChange={() => setCorrectOptionIndex(i)}
                    aria-label={"Correct answer: option " + (i + 1)}
                    className="shrink-0 accent-emerald-500"
                  />
                )}
                <input
                  value={option}
                  onChange={(e) => setOption(i, e.target.value)}
                  placeholder={"Option " + (i + 1)}
                  maxLength={100}
                  className="min-w-0 flex-1 rounded-xl border border-white/10 bg-zinc-800 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
                />
                {options.length > 2 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setOptions(options.filter((_, j) => j !== i))}
                    aria-label={"Remove option " + (i + 1)}
                    className="shrink-0 rounded-full px-2 py-1 text-sm font-bold text-zinc-400 hover:bg-white/10 hover:text-white disabled:opacity-40"
                  >
                    ✕
                  </button>
                )}
              </div>
            ))}
            {options.length < 5 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setOptions([...options, ""])}
                className="rounded-lg px-2 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-40"
              >
                + Add option
              </button>
            )}
            {isQuiz && (
              <p className="text-xs font-semibold text-zinc-300">
                Correct answer — pick the radio next to the right option.
              </p>
            )}
            <label className="flex items-center gap-2 text-xs font-semibold text-zinc-300">
              <input
                type="checkbox"
                checked={anonymous}
                disabled={busy}
                onChange={(e) => setAnonymous(e.target.checked)}
                className="accent-emerald-500"
              />
              Anonymous — show counts only, never who voted
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold text-zinc-300">
              <input
                type="checkbox"
                checked={allowMultiple}
                disabled={busy || isQuiz}
                onChange={(e) => setAllowMultiple(e.target.checked)}
                className="accent-emerald-500"
              />
              Allow multiple answers
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold text-zinc-300">
              <input
                type="checkbox"
                checked={isQuiz}
                disabled={busy}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setIsQuiz(checked);
                  if (checked) setAllowMultiple(false);
                }}
                className="accent-emerald-500"
              />
              Quiz — one correct answer
            </label>
            <input
              value={durationText}
              onChange={(e) => setDurationText(e.target.value)}
              placeholder="Time limit in minutes (optional)"
              inputMode="numeric"
              maxLength={3}
              className="w-full rounded-xl border border-white/10 bg-zinc-800 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="button"
              disabled={busy || !question.trim()}
              onClick={create}
              className="w-full rounded-xl bg-emerald-600 px-3 py-2 text-sm font-bold text-white transition hover:bg-emerald-500 disabled:opacity-40"
            >
              Create poll
            </button>
          </div>
        )}
        {error && <p className="text-xs text-red-400">{error}</p>}

        {sorted.length === 0 && (
          <p className="py-6 text-center text-sm text-zinc-400">No polls yet.</p>
        )}
        {sorted.map((poll) => (
          <PollCard
            key={poll.id}
            poll={poll}
            mySocketId={mySocketId}
            myVote={myVotes[poll.id]}
            canCreate={canCreate}
            votingPaused={votingPaused}
            busy={busy}
            run={run}
            onVote={onVote}
            onClosePoll={onClosePoll}
            now={now}
          />
        ))}
      </div>
    </aside>
  );
}

/** One poll card: voting (single-tap or multi-choice checkboxes),
 *  results, the ticking countdown, and the closed-quiz reveal. The
 *  correct answer is only ever read from the view on a closed quiz —
 *  nothing quiz-specific renders while the poll is open beyond the
 *  Quiz label. */
function PollCard({
  poll,
  mySocketId,
  myVote,
  canCreate,
  votingPaused,
  busy,
  run,
  onVote,
  onClosePoll,
  now,
}: {
  poll: PollView;
  mySocketId: string;
  myVote: number | number[] | undefined;
  canCreate: boolean;
  votingPaused: boolean;
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
  onVote: (pollId: string, selection: number | number[]) => Promise<void>;
  onClosePoll: (pollId: string) => Promise<void>;
  now: number;
}) {
  const open = poll.status === "open";
  const voted = myVote !== undefined;
  const canClose = open && (poll.createdBy.socketId === mySocketId || canCreate);
  const isQuizClosed = poll.status === "closed" && poll.isQuiz;
  const correctCount = pollCorrectCount(poll);
  const remaining = open ? formatPollRemaining(poll.endsAt, now) : null;

  // Multi-choice draft selection, pre-filled from this client's vote
  // so Update vote starts from the current picks; kept in sync when
  // the stored vote changes (a vote just cast, or a re-vote).
  const [selected, setSelected] = useState<number[]>(() =>
    Array.isArray(myVote) ? [...myVote] : [],
  );
  useEffect(() => {
    if (Array.isArray(myVote)) setSelected([...myVote]);
  }, [myVote]);

  const resultRow = (option: string, i: number) => {
    const count = poll.counts[i] ?? 0;
    const pct = poll.totalVotes > 0 ? Math.round((count / poll.totalVotes) * 100) : 0;
    const voters = poll.voters ? poll.voters[i] ?? [] : [];
    const isCorrect = isQuizClosed && poll.correctOptionIndex === i;
    return (
      <div key={i} className="space-y-0.5">
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="min-w-0 truncate font-semibold text-white">
            {option}
            {voteIncludes(myVote, i) && (
              <span className="ml-2 text-xs font-bold text-emerald-300">Your vote</span>
            )}
            {isCorrect && (
              <span className="ml-2 text-xs font-bold text-emerald-300">
                ✓ Correct answer
              </span>
            )}
          </span>
          <span className="shrink-0 text-xs text-zinc-400">
            {count} · {pct}%
          </span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-zinc-800">
          <div
            className="h-full rounded-full bg-emerald-500"
            style={{ width: pct + "%" }}
          />
        </div>
        {voters.length > 0 && (
          <p className="truncate text-xs text-zinc-500">{voters.join(", ")}</p>
        )}
      </div>
    );
  };

  const multiPicker = (label: string) => (
    <div className="space-y-1.5">
      {poll.options.map((option, i) => (
        <label
          key={i}
          className="flex items-center gap-2 rounded-xl border border-white/10 bg-zinc-800 px-3 py-2 text-sm font-semibold text-white"
        >
          <input
            type="checkbox"
            checked={selected.includes(i)}
            disabled={busy || votingPaused}
            onChange={() => setSelected(toggleMultiSelection(selected, i))}
            className="accent-emerald-500"
          />
          {option}
        </label>
      ))}
      <button
        type="button"
        disabled={busy || votingPaused || selected.length === 0}
        onClick={() => void run(() => onVote(poll.id, [...selected]))}
        className="w-full rounded-xl bg-emerald-600 px-3 py-2 text-sm font-bold text-white transition hover:bg-emerald-500 disabled:opacity-40"
      >
        {label}
      </button>
    </div>
  );

  return (
    <div className="space-y-2 rounded-2xl border border-white/10 bg-white/5 p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 flex-1 text-sm font-bold text-white">{poll.question}</p>
        <div className="flex shrink-0 items-center gap-1">
          {poll.isQuiz && (
            <span className="rounded-full bg-violet-600/20 px-2 py-0.5 text-[11px] font-bold text-violet-300">
              Quiz
            </span>
          )}
          {poll.allowMultiple && (
            <span className="rounded-full bg-sky-600/20 px-2 py-0.5 text-[11px] font-bold text-sky-300">
              Multiple answers
            </span>
          )}
          <span
            className={
              "rounded-full px-2 py-0.5 text-[11px] font-bold " +
              (open ? "bg-emerald-600/20 text-emerald-300" : "bg-zinc-700/60 text-zinc-300")
            }
          >
            {open ? "Open" : "Closed"}
          </span>
        </div>
      </div>
      <p className="text-xs text-zinc-400">
        By {poll.createdBy.name}
        {poll.anonymous ? " · Anonymous" : ""} · {poll.totalVotes} vote
        {poll.totalVotes === 1 ? "" : "s"}
      </p>
      {open && remaining !== null && (
        <p className="text-xs font-semibold text-amber-300">
          {"Time remaining: " + remaining}
        </p>
      )}
      {open && votingPaused && (
        <p className="text-xs font-semibold text-amber-300">Voting is paused by the teacher</p>
      )}
      <div className="space-y-1.5">
        {open && !poll.allowMultiple && !voted &&
          poll.options.map((option, i) => (
            <button
              key={i}
              type="button"
              disabled={busy || votingPaused}
              onClick={() => void run(() => onVote(poll.id, i))}
              className="w-full rounded-xl border border-white/10 bg-zinc-800 px-3 py-2 text-left text-sm font-semibold text-white transition hover:border-emerald-500 hover:bg-zinc-700 disabled:opacity-40"
            >
              {option}
            </button>
          ))}
        {open && !poll.allowMultiple && voted && poll.options.map(resultRow)}
        {open && poll.allowMultiple && !voted && multiPicker("Vote")}
        {open && poll.allowMultiple && voted && poll.options.map(resultRow)}
        {!open && poll.options.map(resultRow)}
      </div>
      {open && poll.allowMultiple && voted && multiPicker("Update vote")}
      {isQuizClosed && correctCount !== null && poll.correctOptionIndex !== undefined && (
        <p className="text-xs font-semibold text-emerald-300">
          {correctCount + " of " + poll.totalVotes + " answered correctly"}
        </p>
      )}
      {canClose && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void run(() => onClosePoll(poll.id))}
          className="rounded-lg px-2 py-1.5 text-xs font-semibold text-red-400 hover:bg-red-500/10 disabled:opacity-40"
        >
          Close poll
        </button>
      )}
    </div>
  );
}
