import { useEffect, useRef, useState } from "react";
import { Mic, Video, VideoOff } from "lucide-react";
import { clearStoredDeviceId, getStoredDeviceId, listMediaDevices, storeDeviceId, type DeviceLists } from "../../call/devices.ts";
import type { EntryMedia } from "../../call/joinRoom.ts";

export default function PrejoinDevices({ media, onChange, locked = false, allowCamera = true }: {
  media: EntryMedia;
  onChange: (media: EntryMedia) => void;
  locked?: boolean;
  allowCamera?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const camera = useRef<MediaStream | null>(null);
  const audio = useRef<{ stream: MediaStream; context: AudioContext; frame: number } | null>(null);
  const request = useRef({ cam: 0, mic: 0 });
  const pendingAudioContext = useRef<AudioContext | null>(null);
  const [devices, setDevices] = useState<DeviceLists>({ audioInputs: [], videoInputs: [], audioOutputs: [] });
  const [micId, setMicId] = useState(() => getStoredDeviceId("mic") ?? "");
  const [camId, setCamId] = useState(() => getStoredDeviceId("cam") ?? "");
  const [testingCamera, setTestingCamera] = useState(false);
  const [testingMic, setTestingMic] = useState(false);
  const [cameraPending, setCameraPending] = useState(false);
  const [micPending, setMicPending] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [micError, setMicError] = useState("");
  const [level, setLevel] = useState(0);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      void listMediaDevices().then((result) => { if (active) setDevices(result); }).catch(() => {});
    };
    refresh();
    navigator.mediaDevices?.addEventListener("devicechange", refresh);
    return () => {
      active = false;
      navigator.mediaDevices?.removeEventListener("devicechange", refresh);
    };
  }, []);

  useEffect(() => () => {
    request.current.cam += 1;
    request.current.mic += 1;
    camera.current?.getTracks().forEach((track) => track.stop());
    void pendingAudioContext.current?.close().catch(() => {});
    const test = audio.current;
    if (test) {
      cancelAnimationFrame(test.frame);
      test.stream.getTracks().forEach((track) => track.stop());
      void test.context.close().catch(() => {});
    }
  }, []);

  const toggleCamera = async () => {
    if (camera.current) {
      camera.current.getTracks().forEach((track) => track.stop());
      camera.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
      setTestingCamera(false);
      return;
    }

    const id = ++request.current.cam;
    setCameraPending(true);
    setCameraError("");
    try {
      const deviceId = camId;
      const stream = await navigator.mediaDevices.getUserMedia({ video: deviceId ? { deviceId: { ideal: deviceId } } : true });
      if (id !== request.current.cam || !videoRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      camera.current = stream;
      videoRef.current.srcObject = stream;
      setTestingCamera(true);
      void listMediaDevices().then((devices) => {
        if (id === request.current.cam) setDevices(devices);
      }).catch(() => {});
    } catch {
      if (id === request.current.cam) setCameraError("Camera unavailable. Check your browser permissions or join with video off.");
    } finally {
      if (id === request.current.cam) setCameraPending(false);
    }
  };

  const toggleMic = async () => {
    if (audio.current) {
      const { stream, context, frame } = audio.current;
      audio.current = null;
      cancelAnimationFrame(frame);
      stream.getTracks().forEach((track) => track.stop());
      void context.close().catch(() => {});
      setTestingMic(false);
      setLevel(0);
      return;
    }

    const id = ++request.current.mic;
    setMicPending(true);
    setMicError("");
    let stream: MediaStream | undefined;
    let context: AudioContext | undefined;
    try {
      context = new AudioContext();
      pendingAudioContext.current = context;
      void context.resume().catch(() => {});
      const deviceId = micId;
      stream = await navigator.mediaDevices.getUserMedia({ audio: deviceId ? { deviceId: { ideal: deviceId } } : true });
      if (id !== request.current.mic) {
        stream.getTracks().forEach((track) => track.stop());
        void context.close().catch(() => {});
        return;
      }
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      let previous = 0;
      const test = { stream, context, frame: 0 };
      const sample = (time: number) => {
        if (audio.current !== test) return;
        if (time - previous >= 80) {
          analyser.getByteTimeDomainData(samples);
          const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value - 128)), 0);
          setLevel(Math.min(100, peak * 2));
          previous = time;
        }
        test.frame = requestAnimationFrame(sample);
      };
      pendingAudioContext.current = null;
      audio.current = test;
      test.frame = requestAnimationFrame(sample);
      setTestingMic(true);
      void listMediaDevices().then((devices) => {
        if (id === request.current.mic) setDevices(devices);
      }).catch(() => {});
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      if (context) void context.close().catch(() => {});
      if (id === request.current.mic) setMicError("Microphone unavailable. Check your browser permissions or join muted.");
    } finally {
      if (pendingAudioContext.current === context) pendingAudioContext.current = null;
      if (id === request.current.mic) setMicPending(false);
    }
  };

  return (
    <section className="studio space-y-4 rounded-panel border border-line bg-surface p-4 text-ink sm:p-5" aria-labelledby="prejoin-media-title">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h2 id="prejoin-media-title" className="font-display text-lg font-extrabold">Audio &amp; video</h2>
        <p className="text-xs text-muted">Device tests are private</p>
      </div>
      {allowCamera && <div className="relative grid aspect-video place-items-center overflow-hidden rounded-xl bg-canvas">
        <video ref={videoRef} autoPlay playsInline muted aria-label="Your camera preview" className={`absolute inset-0 size-full -scale-x-100 object-cover ${testingCamera ? "" : "invisible"}`} />
        {!testingCamera && <div className="grid justify-items-center gap-2 text-sm text-muted"><VideoOff size={27} aria-hidden="true" /> Camera preview is off</div>}
      </div>}
      <div className="flex flex-wrap gap-2">
        {allowCamera && <button type="button" className="ui-button ui-button-secondary" disabled={cameraPending} onClick={() => void toggleCamera()}>
          <Video size={16} aria-hidden="true" /> {cameraPending ? "Starting camera…" : testingCamera ? "Stop camera test" : "Test camera"}
        </button>}
        <button type="button" className="ui-button ui-button-secondary" disabled={micPending} onClick={() => void toggleMic()}>
          <Mic size={16} aria-hidden="true" /> {micPending ? "Starting mic…" : testingMic ? "Stop mic test" : "Test microphone"}
        </button>
      </div>
      {testingMic && (
        <label className="flex items-center gap-3 text-xs text-secondary">
          Speak to check your level
          <meter min={0} max={100} value={level} aria-label="Microphone input level" className="min-w-0 flex-1" />
        </label>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {([
          { kind: "mic", label: "Microphone", options: devices.audioInputs, id: micId, busy: testingMic || micPending, setId: setMicId },
          { kind: "cam", label: "Camera", options: devices.videoInputs, id: camId, busy: testingCamera || cameraPending, setId: setCamId },
        ] as const).filter(({ kind }) => kind !== "cam" || allowCamera).map(({ kind, label, options, id, busy, setId }) => (
          <label key={kind} className="min-w-0 text-xs font-semibold text-secondary">
            {label}
            <select
              value={options.some((option) => option.deviceId === id) ? id : ""}
              disabled={locked || busy || !options.some((option) => option.deviceId)}
              onChange={(event) => {
                const selected = event.target.value;
                setId(selected);
                if (selected) storeDeviceId(kind, selected);
                else clearStoredDeviceId(kind);
              }}
              className="ui-field mt-1.5"
            >
              <option value="">System default</option>
              {options.filter((option) => option.deviceId && option.deviceId !== "default").map((option) => <option value={option.deviceId} key={option.deviceId}>{option.label}</option>)}
            </select>
          </label>
        ))}
      </div>
      {(cameraError || micError) && <p role="status" className="text-sm text-warning">{[cameraError, micError].filter(Boolean).join(" ")}</p>}
      <fieldset disabled={locked} className="grid gap-2 border-t border-line pt-3 sm:grid-cols-2">
        <legend className="sr-only">When joining</legend>
        <label className="flex min-h-10 items-center gap-2 rounded-lg bg-soft px-3 text-sm"><input type="checkbox" className="accent-accent" checked={media.micOn} onChange={(event) => onChange({ ...media, micOn: event.target.checked })} /> Microphone on at entry</label>
        {allowCamera && <label className="flex min-h-10 items-center gap-2 rounded-lg bg-soft px-3 text-sm"><input type="checkbox" className="accent-accent" checked={media.camOn} onChange={(event) => onChange({ ...media, camOn: event.target.checked })} /> Camera on at entry</label>}
      </fieldset>
    </section>
  );
}
