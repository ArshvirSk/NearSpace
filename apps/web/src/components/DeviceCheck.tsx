"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  classifyMediaError,
  describeMediaError,
  listInputDevices,
  stopStream,
  type InitialMediaPrefs,
  type MediaDeviceOption,
} from "@/media/deviceCheck";

interface DeviceCheckProps {
  value: InitialMediaPrefs;
  onChange: (next: InitialMediaPrefs) => void;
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

export function DeviceCheck({ value, onChange }: DeviceCheckProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const [checking, setChecking] = useState(false);
  const [micReady, setMicReady] = useState(false);
  const [camReady, setCamReady] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mics, setMics] = useState<MediaDeviceOption[]>([]);
  const [cams, setCams] = useState<MediaDeviceOption[]>([]);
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

      const devs = await listInputDevices().catch(() => ({ mics: [], cams: [] }));
      if (!cancelled) {
        setMics(devs.mics);
        setCams(devs.cams);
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
    // Re-probe when user clicks "Try again" or picks a different device.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, value.audioDeviceId, value.videoDeviceId]);

  const showVideo = camReady && value.camEnabled;

  return (
    <section
      aria-label="Microphone and camera check"
      className="flex flex-col gap-3 rounded-lg border border-current/20 p-4"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium">Check mic and camera</h2>
        {checking && <span className="text-xs text-muted">Checking…</span>}
      </div>

      <div className="relative aspect-video w-full overflow-hidden rounded bg-black/80">
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className={`h-full w-full -scale-x-100 object-cover ${showVideo ? "opacity-100" : "opacity-0"}`}
        />
        {!showVideo && (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-white/75">
            {camReady ? "Camera off" : "No camera preview"}
          </div>
        )}
        <div className="absolute bottom-2 left-2 flex gap-2 text-[11px]">
          <span
            className={`rounded px-2 py-0.5 font-medium ${
              micReady && value.micEnabled
                ? "bg-emerald-600 text-white"
                : "bg-black/70 text-white/80"
            }`}
          >
            {micReady && value.micEnabled ? "Mic ready" : "Mic off"}
          </span>
          <span
            className={`rounded px-2 py-0.5 font-medium ${
              showVideo ? "bg-emerald-600 text-white" : "bg-black/70 text-white/80"
            }`}
          >
            {showVideo ? "Cam ready" : "Cam off"}
          </span>
        </div>
      </div>

      {/* Live mic input bar */}
      <div className="flex items-center gap-2 text-xs text-muted">
        <span>Mic level</span>
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-current/15">
          <div
            className="h-full rounded-full bg-emerald-500 transition-[width] duration-75"
            style={{ width: `${micReady && value.micEnabled ? Math.round(micLevel * 100) : 0}%` }}
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => onChange({ ...value, micEnabled: !value.micEnabled })}
          disabled={!micReady}
          title={
            micReady
              ? undefined
              : checking
                ? "Checking microphone availability…"
                : "Microphone is unavailable or blocked — you can still enter muted."
          }
          className={`rounded border px-3 py-1.5 text-xs font-medium disabled:opacity-50 ${
            micReady && value.micEnabled
              ? "border-emerald-600 bg-emerald-600 text-white"
              : "border-current/30"
          }`}
        >
          {micReady && value.micEnabled ? "Mute mic" : "Turn mic on"}
        </button>
        <button
          type="button"
          onClick={() => onChange({ ...value, camEnabled: !value.camEnabled })}
          disabled={!camReady}
          title={
            camReady
              ? undefined
              : checking
                ? "Checking camera availability…"
                : "Camera is unavailable or blocked — you can still enter with camera off."
          }
          className={`rounded border px-3 py-1.5 text-xs font-medium disabled:opacity-50 ${
            showVideo ? "border-emerald-600 bg-emerald-600 text-white" : "border-current/30"
          }`}
        >
          {showVideo ? "Turn camera off" : "Turn camera on"}
        </button>
      </div>

      {(mics.length > 1 || cams.length > 1) && (
        <div className="flex flex-col gap-2 text-xs">
          {mics.length > 1 && (
            <label className="flex flex-col gap-1">
              Microphone
              <select
                value={value.audioDeviceId ?? ""}
                onChange={(e) => onChange({ ...value, audioDeviceId: e.target.value || undefined })}
                className="rounded border border-current/25 bg-transparent px-2 py-1"
              >
                <option value="">Default microphone</option>
                {mics.map((m) => (
                  <option key={m.deviceId} value={m.deviceId}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {cams.length > 1 && (
            <label className="flex flex-col gap-1">
              Camera
              <select
                value={value.videoDeviceId ?? ""}
                onChange={(e) => onChange({ ...value, videoDeviceId: e.target.value || undefined })}
                className="rounded border border-current/25 bg-transparent px-2 py-1"
              >
                <option value="">Default camera</option>
                {cams.map((c) => (
                  <option key={c.deviceId} value={c.deviceId}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          data-testid="device-error"
          className="flex flex-col gap-2 rounded border border-amber-500/50 bg-amber-500/10 p-3 text-xs"
        >
          <p>{errorMsg}</p>
          <button
            type="button"
            onClick={() => setAttempt((a) => a + 1)}
            className="self-start rounded border border-current/30 px-2.5 py-1 font-medium hover:bg-current/10"
          >
            Try again
          </button>
        </div>
      )}
    </section>
  );
}
