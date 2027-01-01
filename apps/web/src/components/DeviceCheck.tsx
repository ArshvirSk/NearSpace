"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CameraOff,
  Mic,
  MicOff,
  Pencil,
  RefreshCw,
  Volume2,
} from "lucide-react";
import {
  classifyMediaError,
  describeMediaError,
  listInputDevices,
  playSpeakerTestTone,
  stopStream,
  type InitialMediaPrefs,
  type MediaDeviceOption,
} from "@/media/deviceCheck";
import { Button, Select } from "@/components/ui";

interface DeviceCheckProps {
  value: InitialMediaPrefs;
  onChange: (next: InitialMediaPrefs) => void;
  displayName?: string;
  avatarNode?: React.ReactNode;
  teamBadge?: React.ReactNode;
  onEditIdentity?: () => void;
}

const PROBE_TIMEOUT_MS = 3500;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(
      () =>
        reject(Object.assign(new Error("Device check timed out"), { name: "NotReadableError" })),
      ms,
    );
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (err) => {
        clearTimeout(t);
        reject(err);
      },
    );
  });
}

export function DeviceCheck({
  value,
  onChange,
  displayName,
  avatarNode,
  teamBadge,
  onEditIdentity,
}: DeviceCheckProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const [checking, setChecking] = useState(false);
  const [micReady, setMicReady] = useState(false);
  const [camReady, setCamReady] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [testingSpeaker, setTestingSpeaker] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mics, setMics] = useState<MediaDeviceOption[]>([]);
  const [cams, setCams] = useState<MediaDeviceOption[]>([]);
  const [speakers, setSpeakers] = useState<MediaDeviceOption[]>([]);
  const [attempt, setAttempt] = useState(0);

  const valueRef = useRef(value);
  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  const stopPreview = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    stopStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setMicLevel(0);
  }, []);

  const attachAudioMeter = useCallback((stream: MediaStream) => {
    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) return;
    try {
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(new MediaStream(audioTracks));
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!mountedRef.current) return;
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i] ?? 0;
        const avg = sum / Math.max(1, data.length);
        setMicLevel(Math.min(1, avg / 90));
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      // Audio meter is optional; ignore browsers that block AudioContext before interaction.
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;

    async function probe() {
      stopPreview();
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        setErrorMsg(describeMediaError("unsupported", "microphone and camera"));
        setMicReady(false);
        setCamReady(false);
        onChange({ ...valueRef.current, micEnabled: false, camEnabled: false });
        return;
      }

      setChecking(true);
      setErrorMsg(null);

      let micStream: MediaStream | null = null;
      let camStream: MediaStream | null = null;
      const messages: string[] = [];

      const [micRes, camRes] = await Promise.allSettled([
        withTimeout(
          navigator.mediaDevices.getUserMedia({
            audio: valueRef.current.audioDeviceId
              ? { deviceId: { ideal: valueRef.current.audioDeviceId } }
              : true,
          }),
          PROBE_TIMEOUT_MS,
        ),
        withTimeout(
          navigator.mediaDevices.getUserMedia({
            video: valueRef.current.videoDeviceId
              ? { deviceId: { ideal: valueRef.current.videoDeviceId } }
              : true,
          }),
          PROBE_TIMEOUT_MS,
        ),
      ]);

      if (micRes.status === "fulfilled") {
        micStream = micRes.value;
      } else {
        messages.push(describeMediaError(classifyMediaError(micRes.reason), "microphone"));
      }

      if (camRes.status === "fulfilled") {
        camStream = camRes.value;
      } else {
        messages.push(describeMediaError(classifyMediaError(camRes.reason), "camera"));
      }

      if (cancelled) {
        stopStream(micStream);
        stopStream(camStream);
        return;
      }

      const combined = new MediaStream([
        ...(micStream?.getAudioTracks() ?? []),
        ...(camStream?.getVideoTracks() ?? []),
      ]);
      streamRef.current = combined;

      const hasMic = Boolean(micStream && micStream.getAudioTracks().length > 0);
      const hasCam = Boolean(camStream && camStream.getVideoTracks().length > 0);
      setMicReady(hasMic);
      setCamReady(hasCam);

      if (hasCam && videoRef.current) {
        videoRef.current.srcObject = new MediaStream(camStream!.getVideoTracks());
      }
      if (hasMic) {
        attachAudioMeter(combined);
      }

      const devs = await listInputDevices().catch(() => ({ mics: [], cams: [], speakers: [] }));
      if (!cancelled) {
        setMics(devs.mics);
        setCams(devs.cams);
        setSpeakers(devs.speakers);
        setChecking(false);
        setErrorMsg(messages.length > 0 ? messages[0]! : null);
        onChange({
          ...valueRef.current,
          micEnabled: hasMic && valueRef.current.micEnabled,
          camEnabled: hasCam && valueRef.current.camEnabled,
        });
      }
    }

    void probe();
    return () => {
      cancelled = true;
      mountedRef.current = false;
      stopPreview();
    };
    // Re-probe when user clicks "Try again" or picks a different input device.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, value.audioDeviceId, value.videoDeviceId]);

  const showVideo = camReady && value.camEnabled;
  const micActive = micReady && value.micEnabled;

  async function handleTestSpeakers() {
    setTestingSpeaker(true);
    await playSpeakerTestTone(value.speakerDeviceId);
    setTimeout(() => {
      if (mountedRef.current) setTestingSpeaker(false);
    }, 550);
  }

  const camOptions =
    cams.length > 0
      ? cams.map((c) => ({ value: c.deviceId, label: c.label }))
      : [{ value: "", label: checking ? "Checking cameras…" : "Default camera" }];

  const micOptions =
    mics.length > 0
      ? mics.map((m) => ({ value: m.deviceId, label: m.label }))
      : [{ value: "", label: checking ? "Checking microphones…" : "Default microphone" }];

  const speakerOptions =
    speakers.length > 0
      ? speakers.map((s) => ({ value: s.deviceId, label: s.label }))
      : [{ value: "", label: "Default speakers" }];

  return (
    <section aria-label="Microphone and camera check" className="flex flex-col gap-4">
      {/* Round Kumospace-style camera/avatar preview */}
      <div className="flex flex-col items-center gap-2.5">
        <div className="relative flex flex-col items-center">
          <div className="relative h-36 w-36 overflow-hidden rounded-full border-2 border-border-strong bg-surface-2 shadow-[var(--shadow-md)]">
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              className={`h-full w-full -scale-x-100 object-cover transition-opacity ${showVideo ? "opacity-100" : "opacity-0"}`}
            />
            {!showVideo && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
                {avatarNode ?? <CameraOff className="h-7 w-7 text-muted" aria-hidden />}
                <span className="text-[11px] font-medium text-muted">
                  {checking ? "Checking…" : camReady ? "Camera off" : "No camera"}
                </span>
              </div>
            )}
          </div>

          {/* Floating round Camera & Mic toggles anchored at bottom of preview */}
          <div className="-mt-5 z-10 flex items-center gap-2 rounded-full border border-border-strong bg-surface-elevated p-1 shadow-[var(--shadow-md)]">
            <button
              type="button"
              aria-label={showVideo ? "Turn camera off" : "Turn camera on"}
              aria-pressed={showVideo}
              disabled={!camReady}
              onClick={() => onChange({ ...value, camEnabled: !value.camEnabled })}
              className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-40 ${
                showVideo
                  ? "bg-surface-2 text-fg hover:bg-border"
                  : "bg-danger text-white hover:opacity-90"
              }`}
            >
              {showVideo ? (
                <Camera className="h-4 w-4" aria-hidden />
              ) : (
                <CameraOff className="h-4 w-4" aria-hidden />
              )}
            </button>
            <button
              type="button"
              aria-label={micActive ? "Mute microphone" : "Unmute microphone"}
              aria-pressed={micActive}
              disabled={!micReady}
              onClick={() => onChange({ ...value, micEnabled: !value.micEnabled })}
              className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-40 ${
                micActive
                  ? "bg-surface-2 text-fg hover:bg-border"
                  : "bg-danger text-white hover:opacity-90"
              }`}
            >
              {micActive ? (
                <Mic className="h-4 w-4" aria-hidden />
              ) : (
                <MicOff className="h-4 w-4" aria-hidden />
              )}
            </button>
          </div>
        </div>

        {/* Name + Team pill + compact Edit control */}
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span className="text-sm font-semibold text-fg">{displayName?.trim() || "Guest"}</span>
          {teamBadge}
          {onEditIdentity && (
            <button
              type="button"
              data-testid="edit-avatar-team-btn"
              onClick={onEditIdentity}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-border-strong bg-surface px-2.5 py-0.5 text-[11px] font-medium text-muted transition hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Pencil className="h-3 w-3" aria-hidden />
              Edit
            </button>
          )}
        </div>
      </div>

      {/* Custom device dropdowns (zero native <select>) */}
      <div className="space-y-3">
        <Select
          label="Camera"
          testId="join-camera-select"
          value={value.videoDeviceId ?? camOptions[0]?.value ?? ""}
          onChange={(v) => onChange({ ...value, videoDeviceId: v || undefined })}
          leftIcon={<Camera className="h-4 w-4" aria-hidden />}
          options={camOptions}
        />

        <div className="space-y-1.5">
          <Select
            label="Microphone"
            testId="join-mic-select"
            value={value.audioDeviceId ?? micOptions[0]?.value ?? ""}
            onChange={(v) => onChange({ ...value, audioDeviceId: v || undefined })}
            leftIcon={<Mic className="h-4 w-4" aria-hidden />}
            options={micOptions}
          />
          <div className="flex items-center gap-2 px-0.5 text-[11px] text-muted">
            <span className="shrink-0">Mic level</span>
            <div
              className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2"
              aria-label="Microphone input level"
            >
              <div
                className="h-full rounded-full bg-success transition-[width] duration-75"
                style={{ width: `${micActive ? Math.round(micLevel * 100) : 0}%` }}
              />
            </div>
          </div>
        </div>

        <div className="flex items-end gap-2">
          <Select
            label="Speakers"
            testId="join-speaker-select"
            className="min-w-0 flex-1"
            value={value.speakerDeviceId ?? speakerOptions[0]?.value ?? ""}
            onChange={(v) => onChange({ ...value, speakerDeviceId: v || undefined })}
            leftIcon={<Volume2 className="h-4 w-4" aria-hidden />}
            options={speakerOptions}
          />
          <Button
            variant="secondary"
            size="md"
            data-testid="test-speakers-btn"
            onClick={() => void handleTestSpeakers()}
            className="shrink-0"
          >
            {testingSpeaker ? "Playing…" : "Test"}
          </Button>
        </div>
      </div>

      {/* Clear permission error banner */}
      {errorMsg && (
        <div
          role="status"
          data-testid="media-permission-error"
          className="flex items-start justify-between gap-3 rounded-[var(--radius-md)] border border-warning/40 bg-warning-soft p-3 text-xs text-fg"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
            <p className="leading-relaxed">{errorMsg}</p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setAttempt((a) => a + 1)}
            className="shrink-0"
          >
            <RefreshCw className="h-3 w-3" aria-hidden />
            Try again
          </Button>
        </div>
      )}
    </section>
  );
}
