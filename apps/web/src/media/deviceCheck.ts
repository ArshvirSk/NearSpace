export type MediaPermissionError = "denied" | "not_found" | "in_use" | "unsupported" | "error";

export interface InitialMediaPrefs {
  micEnabled: boolean;
  camEnabled: boolean;
  audioDeviceId?: string;
  videoDeviceId?: string;
  speakerDeviceId?: string;
}

export interface MediaDeviceOption {
  deviceId: string;
  label: string;
  kind: "audioinput" | "videoinput" | "audiooutput";
}

export function classifyMediaError(err: unknown): MediaPermissionError {
  if (typeof err !== "object" || err === null) return "error";
  const name = "name" in err && typeof err.name === "string" ? err.name : "";
  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return "denied";
    case "NotFoundError":
    case "DevicesNotFoundError":
      return "not_found";
    case "NotReadableError":
    case "TrackStartError":
      return "in_use";
    case "OverconstrainedError":
    case "TypeError":
      return "unsupported";
    default:
      return "error";
  }
}

export function describeMediaError(
  kind: MediaPermissionError,
  device: "microphone" | "camera" | "microphone and camera",
): string {
  switch (kind) {
    case "denied":
      return `Access to your ${device} is blocked. Click the lock or camera icon in your browser's address bar, set ${device} to Allow, then click Try again. You can still enter now with media off.`;
    case "not_found":
      return `No ${device} was found on this device. Connect one or continue without it.`;
    case "in_use":
      return `Your ${device} is being used by another app or tab. Close it and click Try again.`;
    case "unsupported":
      return `This browser could not open your ${device}. Try Chrome, Edge, Firefox or Safari over HTTPS or localhost.`;
    default:
      return `Could not access your ${device}. You can still enter and try again inside.`;
  }
}

export function stopStream(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignore already-stopped tracks.
    }
  }
}

export async function listInputDevices(): Promise<{
  mics: MediaDeviceOption[];
  cams: MediaDeviceOption[];
  speakers: MediaDeviceOption[];
}> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) {
    return { mics: [], cams: [], speakers: [] };
  }
  const devices = await navigator.mediaDevices.enumerateDevices();
  const mics: MediaDeviceOption[] = [];
  const cams: MediaDeviceOption[] = [];
  const speakers: MediaDeviceOption[] = [];
  let micIdx = 1;
  let camIdx = 1;
  let spkIdx = 1;
  for (const d of devices) {
    if (d.kind === "audioinput") {
      mics.push({
        deviceId: d.deviceId,
        label: d.label || `Microphone ${micIdx++}`,
        kind: "audioinput",
      });
    } else if (d.kind === "videoinput") {
      cams.push({
        deviceId: d.deviceId,
        label: d.label || `Camera ${camIdx++}`,
        kind: "videoinput",
      });
    } else if (d.kind === "audiooutput") {
      speakers.push({
        deviceId: d.deviceId,
        label: d.label || `Speaker ${spkIdx++}`,
        kind: "audiooutput",
      });
    }
  }
  return { mics, cams, speakers };
}

/** Plays a soft two-note chime through the selected speaker (when supported) to test output. */
export async function playSpeakerTestTone(sinkId?: string): Promise<void> {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  const ctx = new AudioCtx();
  try {
    const maybeSink = ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
    if (sinkId && typeof maybeSink.setSinkId === "function") {
      await maybeSink.setSinkId(sinkId).catch(() => {});
    }
    const now = ctx.currentTime;
    for (const [offset, freq] of [
      [0, 523.25],
      [0.14, 659.25],
    ] as const) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + offset);
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.linearRampToValueAtTime(0.12, now + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.28);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.3);
    }
    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 650);
  } catch {
    void ctx.close().catch(() => {});
  }
}
