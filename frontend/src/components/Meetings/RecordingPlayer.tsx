import { useEffect, useRef, useState } from "react";
import { recordingPlaybackUrl, type RecordingView } from "../../call/recordings.ts";

export default function RecordingPlayer({ recording, token, onClose }: {
  recording: RecordingView;
  token?: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [url, setUrl] = useState<string>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void recordingPlaybackUrl(recording, token, controller.signal).then(setUrl).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Couldn’t play the recording.");
    });
    return () => controller.abort();
  }, [recording, token, attempt]);

  return (
    <dialog ref={dialog} onCancel={onClose} aria-labelledby="recording-title" className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-4xl rounded-panel border border-line bg-surface p-4 text-ink backdrop:bg-black/70 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 id="recording-title" className="font-display text-lg font-bold">Class recording</h2>
        <button type="button" className="ui-button ui-button-secondary" onClick={onClose}>Close</button>
      </div>
      {error ? (
        <div className="space-y-3">
          <p role="alert" className="text-sm text-danger">{error}</p>
          <button type="button" className="ui-button ui-button-secondary" onClick={() => { setError(""); setUrl(undefined); setAttempt((n) => n + 1); }}>Retry playback</button>
        </div>
      ) : url ? (
        <video aria-label={recording.fileName} src={url} controls playsInline preload="metadata" className="max-h-[70dvh] w-full rounded-xl bg-black" onError={() => setError("Playback couldn’t start or expired. Try again or download the recording.")} />
      ) : <p role="status" className="text-sm text-muted">Opening recording…</p>}
    </dialog>
  );
}
