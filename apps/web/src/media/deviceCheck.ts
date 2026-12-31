export type MediaPermissionError = "denied" | "not_found" | "in_use" | "unsupported" | "error";

export interface InitialMediaPrefs {
  micEnabled: boolean;
  camEnabled: boolean;
  audioDeviceId?: string;
  videoDeviceId?: string;
}

export interface MediaDeviceOption {
  deviceId: string;
  label: string;
  kind: "audioinput" | "videoinput";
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
}> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) {
    return { mics: [], cams: [] };
  }
  const devices = await navigator.mediaDevices.enumerateDevices();
  const mics: MediaDeviceOption[] = [];
  const cams: MediaDeviceOption[] = [];
  let micIdx = 1;
  let camIdx = 1;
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
    }
  }
  return { mics, cams };
}
