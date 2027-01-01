"use client";

import { useMemo, useState } from "react";
import type { Emote, Status } from "@nearspace/shared";
import {
  Check,
  ChevronUp,
  CircleDot,
  LayoutGrid,
  LogOut,
  Mic,
  MicOff,
  MonitorUp,
  PictureInPicture2,
  Smile,
  Video,
  VideoOff,
} from "lucide-react";
import { Menu, Tooltip, type MenuItem } from "./ui";

interface OfficeBottomBarProps {
  status: Status;
  onChangeStatus: (status: Status) => void;
  micEnabled: boolean;
  camEnabled: boolean;
  canPublish: boolean;
  mediaConnected: boolean;
  mediaDisabledReason?: string;
  isSharing: boolean;
  activeShareName: string | null;
  activeShareIsSelf: boolean;
  shareDisabledReason?: string;
  audioInputs: MediaDeviceInfo[];
  videoInputs: MediaDeviceInfo[];
  audioOutputs: MediaDeviceInfo[];
  selectedMicId: string;
  selectedCamId: string;
  selectedSpeakerId: string;
  onRefreshDevices: () => void;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onSelectMic: (deviceId: string, label: string) => void;
  onSelectCam: (deviceId: string, label: string) => void;
  onSelectSpeaker: (deviceId: string, label: string) => void;
  onToggleShare: () => void;
  handRaised: boolean;
  onSendEmote: (emote: Emote) => void;
  galleryOpen: boolean;
  onToggleGallery: () => void;
  popoutActive: boolean;
  onTogglePopout: () => void;
  onRequestLeave: () => void;
}

const STATUS_DOT: Record<Status, string> = {
  free: "bg-success",
  busy: "bg-danger",
  away: "bg-warning",
};

const STATUS_LABEL: Record<Status, string> = {
  free: "Free",
  busy: "Busy",
  away: "Away",
};

const REACTIONS: { emote: Emote; emoji: string; label: string }[] = [
  { emote: "wave", emoji: "👋", label: "Wave" },
  { emote: "clap", emoji: "👏", label: "Clap" },
  { emote: "thumbs_up", emoji: "👍", label: "Thumbs up" },
  { emote: "heart", emoji: "❤️", label: "Heart" },
  { emote: "raise_hand", emoji: "✋", label: "Raise hand" },
  { emote: "dance", emoji: "💃", label: "Dance" },
];

export function OfficeBottomBar({
  status,
  onChangeStatus,
  micEnabled,
  camEnabled,
  canPublish,
  mediaConnected,
  mediaDisabledReason,
  isSharing,
  activeShareName,
  activeShareIsSelf,
  shareDisabledReason,
  audioInputs,
  videoInputs,
  audioOutputs,
  selectedMicId,
  selectedCamId,
  selectedSpeakerId,
  onRefreshDevices,
  onToggleMic,
  onToggleCam,
  onSelectMic,
  onSelectCam,
  onSelectSpeaker,
  onToggleShare,
  handRaised,
  onSendEmote,
  galleryOpen,
  onToggleGallery,
  popoutActive,
  onTogglePopout,
  onRequestLeave,
}: OfficeBottomBarProps) {
  const [reactOpen, setReactOpen] = useState(false);

  const camItems: MenuItem[] = useMemo(() => {
    const items: MenuItem[] = [
      {
        id: "cam-default",
        label: "Default camera",
        icon: selectedCamId === "" ? <Check className="h-3.5 w-3.5 text-accent" /> : undefined,
        onSelect: () => onSelectCam("", "Default camera"),
      },
      ...videoInputs.map((d, i) => {
        const label = d.label || `Camera ${i + 1}`;
        return {
          id: `cam-${d.deviceId || i}`,
          label,
          icon:
            selectedCamId === d.deviceId ? (
              <Check className="h-3.5 w-3.5 text-accent" />
            ) : undefined,
          onSelect: () => onSelectCam(d.deviceId, label),
        };
      }),
    ];
    return items;
  }, [videoInputs, selectedCamId, onSelectCam]);

  const micItems: MenuItem[] = useMemo(() => {
    const items: MenuItem[] = [
      {
        id: "mic-default",
        label: "Default microphone",
        icon: selectedMicId === "" ? <Check className="h-3.5 w-3.5 text-accent" /> : undefined,
        onSelect: () => onSelectMic("", "Default microphone"),
      },
      ...audioInputs.map((d, i) => {
        const label = d.label || `Microphone ${i + 1}`;
        return {
          id: `mic-${d.deviceId || i}`,
          label,
          icon:
            selectedMicId === d.deviceId ? (
              <Check className="h-3.5 w-3.5 text-accent" />
            ) : undefined,
          onSelect: () => onSelectMic(d.deviceId, label),
        };
      }),
    ];
    if (audioOutputs.length > 0) {
      items.push(
        ...audioOutputs.map((d, i) => {
          const label = d.label || `Speaker ${i + 1}`;
          return {
            id: `spk-${d.deviceId || i}`,
            label: `Speaker: ${label}`,
            icon:
              selectedSpeakerId === d.deviceId ? (
                <Check className="h-3.5 w-3.5 text-accent" />
              ) : undefined,
            onSelect: () => onSelectSpeaker(d.deviceId, label),
          };
        }),
      );
    }
    return items;
  }, [audioInputs, audioOutputs, selectedMicId, selectedSpeakerId, onSelectMic, onSelectSpeaker]);

  const statusItems: MenuItem[] = useMemo(
    () => [
      {
        id: "free",
        label: "Free",
        icon: <span className="h-2 w-2 rounded-full bg-success" />,
        onSelect: () => onChangeStatus("free"),
      },
      {
        id: "busy",
        label: "Busy (blocks audio)",
        icon: <span className="h-2 w-2 rounded-full bg-danger" />,
        onSelect: () => onChangeStatus("busy"),
      },
      {
        id: "away",
        label: "Away",
        icon: <span className="h-2 w-2 rounded-full bg-warning" />,
        onSelect: () => onChangeStatus("away"),
      },
    ],
    [onChangeStatus],
  );

  const shareDisabled =
    !mediaConnected || !canPublish || (activeShareName !== null && !activeShareIsSelf);

  return (
    <div
      data-testid="bottom-bar"
      className="pointer-events-none absolute bottom-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2.5"
    >
      {/* Quick reactions popover anchored above bottom bar */}
      {reactOpen && (
        <div
          role="dialog"
          aria-label="Reactions"
          className="pointer-events-auto absolute bottom-16 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-[var(--radius-lg)] border border-border-strong bg-surface/95 p-1.5 shadow-[var(--shadow-lg)] backdrop-blur-md"
        >
          {REACTIONS.map((r) => {
            const label =
              r.emote === "raise_hand" ? (handRaised ? "Lower hand" : "Raise hand") : r.label;
            return (
              <Tooltip key={r.emote} content={label} side="top">
                <button
                  type="button"
                  aria-label={label}
                  onClick={() => {
                    onSendEmote(r.emote);
                    setReactOpen(false);
                  }}
                  className={`flex h-9 w-9 items-center justify-center rounded-[var(--radius-md)] text-base transition hover:scale-110 ${
                    r.emote === "raise_hand" && handRaised
                      ? "bg-warning-soft ring-1 ring-warning"
                      : "hover:bg-surface-hover"
                  }`}
                >
                  {r.emoji}
                </button>
              </Tooltip>
            );
          })}
        </div>
      )}

      {/* Main centre bar: icon over label */}
      <div className="pointer-events-auto flex items-center gap-1 rounded-[var(--radius-xl)] border border-border-strong bg-surface/95 px-2 py-1.5 text-fg shadow-[var(--shadow-lg)] backdrop-blur-md">
        {/* Camera + device menu */}
        <div className="flex items-stretch">
          <Tooltip content={mediaDisabledReason ?? "Toggle camera (V)"} side="top">
            <button
              type="button"
              data-testid="btn-camera"
              aria-pressed={camEnabled}
              disabled={!mediaConnected || !canPublish}
              onClick={onToggleCam}
              className={`flex min-w-[54px] flex-col items-center justify-center gap-0.5 rounded-l-[var(--radius-md)] px-2 py-1 text-[10px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40 ${
                camEnabled
                  ? "bg-success-soft text-success hover:brightness-95"
                  : "text-fg-subtle hover:bg-surface-hover hover:text-fg"
              }`}
            >
              {camEnabled ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
              <span>Camera</span>
            </button>
          </Tooltip>
          <Menu
            align="left"
            side="top"
            label="Select camera"
            items={camItems}
            trigger={
              <button
                type="button"
                aria-label="Select camera"
                onClick={onRefreshDevices}
                className="flex items-center justify-center rounded-r-[var(--radius-md)] border-l border-border px-1 text-muted transition hover:bg-surface-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <ChevronUp className="h-3 w-3" />
              </button>
            }
          />
        </div>

        {/* Mic + device menu */}
        <div className="flex items-stretch">
          <Tooltip content={mediaDisabledReason ?? "Toggle microphone (M)"} side="top">
            <button
              type="button"
              data-testid="btn-mic"
              aria-pressed={micEnabled}
              disabled={!mediaConnected || !canPublish}
              onClick={onToggleMic}
              className={`flex min-w-[50px] flex-col items-center justify-center gap-0.5 rounded-l-[var(--radius-md)] px-2 py-1 text-[10px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40 ${
                micEnabled
                  ? "bg-success-soft text-success hover:brightness-95"
                  : "text-fg-subtle hover:bg-surface-hover hover:text-fg"
              }`}
            >
              {micEnabled ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
              <span>Mic</span>
            </button>
          </Tooltip>
          <Menu
            align="left"
            side="top"
            label="Select microphone and speakers"
            items={micItems}
            trigger={
              <button
                type="button"
                aria-label="Select microphone and speakers"
                onClick={onRefreshDevices}
                className="flex items-center justify-center rounded-r-[var(--radius-md)] border-l border-border px-1 text-muted transition hover:bg-surface-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <ChevronUp className="h-3 w-3" />
              </button>
            }
          />
        </div>

        <span className="mx-0.5 h-7 w-px bg-border" aria-hidden />

        {/* Status menu */}
        <Menu
          align="left"
          side="top"
          label="Set status"
          items={statusItems}
          trigger={
            <button
              type="button"
              data-testid="status-select"
              aria-label={`Status: ${STATUS_LABEL[status]}`}
              className="flex min-w-[52px] flex-col items-center justify-center gap-0.5 rounded-[var(--radius-md)] px-2 py-1 text-[10px] font-medium text-fg-subtle transition hover:bg-surface-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span className="relative flex h-4 w-4 items-center justify-center">
                <CircleDot className="h-4 w-4" />
                <span
                  className={`absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full ring-1 ring-surface ${STATUS_DOT[status]}`}
                />
              </span>
              <span>{STATUS_LABEL[status]}</span>
            </button>
          }
        />

        {/* Share */}
        <Tooltip
          content={shareDisabledReason ?? (isSharing ? "Stop sharing" : "Share screen")}
          side="top"
        >
          <button
            type="button"
            data-testid="share-button"
            aria-pressed={isSharing}
            disabled={shareDisabled}
            onClick={onToggleShare}
            className={`flex min-w-[52px] flex-col items-center justify-center gap-0.5 rounded-[var(--radius-md)] px-2 py-1 text-[10px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40 ${
              isSharing
                ? "bg-accent text-white"
                : "text-fg-subtle hover:bg-surface-hover hover:text-fg"
            }`}
          >
            <MonitorUp className="h-4 w-4" />
            <span>{isSharing ? "Stop" : "Share"}</span>
          </button>
        </Tooltip>

        {/* React */}
        <Tooltip content="Send a reaction" side="top">
          <button
            type="button"
            data-testid="react-toggle"
            aria-expanded={reactOpen}
            onClick={() => setReactOpen((o) => !o)}
            className={`flex min-w-[52px] flex-col items-center justify-center gap-0.5 rounded-[var(--radius-md)] px-2 py-1 text-[10px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              reactOpen || handRaised
                ? "bg-accent-soft text-accent"
                : "text-fg-subtle hover:bg-surface-hover hover:text-fg"
            }`}
          >
            <Smile className="h-4 w-4" />
            <span>React</span>
          </button>
        </Tooltip>

        {/* Gallery */}
        <Tooltip content="Toggle video gallery" side="top">
          <button
            type="button"
            data-testid="gallery-toggle"
            aria-pressed={galleryOpen}
            onClick={onToggleGallery}
            className={`flex min-w-[52px] flex-col items-center justify-center gap-0.5 rounded-[var(--radius-md)] px-2 py-1 text-[10px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              galleryOpen
                ? "bg-accent-soft text-accent"
                : "text-fg-subtle hover:bg-surface-hover hover:text-fg"
            }`}
          >
            <LayoutGrid className="h-4 w-4" />
            <span>Gallery</span>
          </button>
        </Tooltip>

        {/* Pop-out */}
        <Tooltip content="Pop out video view" side="top">
          <button
            type="button"
            data-testid="popout-toggle"
            aria-pressed={popoutActive}
            onClick={onTogglePopout}
            className={`flex min-w-[54px] flex-col items-center justify-center gap-0.5 rounded-[var(--radius-md)] px-2 py-1 text-[10px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              popoutActive
                ? "bg-accent-soft text-accent"
                : "text-fg-subtle hover:bg-surface-hover hover:text-fg"
            }`}
          >
            <PictureInPicture2 className="h-4 w-4" />
            <span>Pop-out</span>
          </button>
        </Tooltip>
      </div>

      {/* Leave stands apart in its own danger pill */}
      <Tooltip content="Leave office" side="top">
        <button
          type="button"
          data-testid="leave-button"
          onClick={onRequestLeave}
          className="pointer-events-auto flex min-w-[58px] flex-col items-center justify-center gap-0.5 rounded-[var(--radius-xl)] border border-danger/30 bg-danger px-3 py-2 text-[10px] font-semibold text-white shadow-[var(--shadow-lg)] transition hover:bg-danger-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
        >
          <LogOut className="h-4 w-4" />
          <span>Leave</span>
        </button>
      </Tooltip>
    </div>
  );
}
