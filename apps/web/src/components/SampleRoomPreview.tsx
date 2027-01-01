"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ASSETS, tilesV2, type FloorTheme } from "@nearspace/shared";

const TILE = 32;
const MAP_W = 26;
const MAP_H = 15;
const IDX = tilesV2.index as Record<string, number>;
const tileId = (key: string): number => IDX[key] ?? 0;

const THEME_FLOOR: Record<FloorTheme, [string, string]> = {
  warm: ["FLOOR_WARM_A", "FLOOR_WARM_B"],
  slate: ["FLOOR_SLATE_A", "FLOOR_SLATE_B"],
  studio: ["FLOOR_STUDIO_A", "FLOOR_STUDIO_B"],
};

interface SampleState {
  theme: FloorTheme;
  zoom: number;
  doorOpen: boolean;
}

export function SampleRoomPreview() {
  const hostRef = useRef<HTMLDivElement>(null);
  const ctrlRef = useRef<{
    setTheme: (t: FloorTheme) => void;
    setZoom: (delta: number | "reset") => void;
    toggleDoor: () => void;
  } | null>(null);

  const [state, setState] = useState<SampleState>({
    theme: "warm",
    zoom: 2,
    doorOpen: false,
  });

  useEffect(() => {
    let destroyed = false;
    let game: { destroy: (rm: boolean) => void } | null = null;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    void import("phaser").then(({ default: Phaser }) => {
      if (destroyed || !hostRef.current) return;

      let currentTheme: FloorTheme = "warm";
      let doorOpen = false;
      let userZoomOffset = 0;

      class SampleScene extends Phaser.Scene {
        private floorTiles: Phaser.GameObjects.Image[] = [];
        private doorSprites: Phaser.GameObjects.Image[] = [];
        private me!: {
          sprite: Phaser.GameObjects.Sprite;
          tag: Phaser.GameObjects.Text;
          x: number;
          y: number;
          dir: string;
        };
        private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
        private wasd!: Record<"W" | "A" | "S" | "D", Phaser.Input.Keyboard.Key>;
        private baseZoom = 2;

        constructor() {
          super("sample");
        }

        preload() {
          this.load.spritesheet("tilesV2", ASSETS.tileset, {
            frameWidth: TILE,
            frameHeight: TILE,
          });
          this.load.spritesheet("avatarsV2", ASSETS.avatars, {
            frameWidth: TILE,
            frameHeight: TILE,
          });
        }

        private minFillZoom() {
          const zX = this.scale.width / (MAP_W * TILE);
          const zY = this.scale.height / (MAP_H * TILE);
          return Math.max(zX, zY, 1);
        }

        private applyZoom() {
          const minZ = this.minFillZoom();
          const z = Math.max(minZ, Math.min(3.5, Math.max(this.baseZoom, minZ) + userZoomOffset));
          this.cameras.main.setZoom(z);
          setState((s) => ({ ...s, zoom: Number(z.toFixed(2)) }));
        }

        private putProp(
          tx: number,
          ty: number,
          key: string,
          depthY?: number,
        ): Phaser.GameObjects.Image {
          const img = this.add.image(tx * TILE + 16, ty * TILE + 16, "tilesV2", IDX[key]);
          img.setDepth(depthY ?? (ty + 1) * TILE);
          return img;
        }

        private putAvatar(
          tx: number,
          ty: number,
          avatarIdx: number,
          name: string,
          statusColor: number,
          speaking = false,
          dirRow = 0,
        ) {
          const x = tx * TILE + 16;
          const y = ty * TILE + 24;
          const baseFrame = (avatarIdx * 4 + dirRow) * tilesV2.avatarFrames;
          const avatarStates = tilesV2.avatarStates as { idle: number[]; talk: number[] };

          const idleKey = `idle-${avatarIdx}-${dirRow}`;
          if (!this.anims.exists(idleKey)) {
            this.anims.create({
              key: idleKey,
              frames: avatarStates.idle.map((step) => ({
                key: "avatarsV2",
                frame: baseFrame + step,
              })),
              frameRate: 1.8,
              repeat: -1,
            });
          }
          const talkKey = `talk-${avatarIdx}-${dirRow}`;
          if (!this.anims.exists(talkKey)) {
            this.anims.create({
              key: talkKey,
              frames: avatarStates.talk.map((step) => ({
                key: "avatarsV2",
                frame: baseFrame + step,
              })),
              frameRate: 5,
              repeat: -1,
            });
          }

          if (speaking) {
            const ring = this.add
              .circle(x, y - 4, 15, 0x10b981, 0.16)
              .setStrokeStyle(2, 0x10b981, 0.9)
              .setDepth(y + 1);
            if (!reducedMotion) {
              this.tweens.add({
                targets: ring,
                scale: { from: 0.95, to: 1.22 },
                alpha: { from: 0.9, to: 0.3 },
                duration: 900,
                yoyo: true,
                repeat: -1,
              });
            }
          }

          const sp = this.add.sprite(x, y - 10, "avatarsV2", baseFrame).setDepth(y);
          if (reducedMotion) {
            const firstFrame = speaking ? avatarStates.talk[0] : avatarStates.idle[0];
            sp.setFrame(baseFrame + (firstFrame ?? 0));
          } else {
            sp.play(speaking ? talkKey : idleKey);
          }

          const label = this.add
            .text(x, y - 31, name, {
              fontFamily: "system-ui, sans-serif",
              fontSize: "9px",
              fontStyle: "bold",
              color: "#ffffff",
              backgroundColor: "#18181bd9",
              padding: { x: 4, y: 1.5 },
              resolution: 2,
            })
            .setOrigin(0.5, 1)
            .setDepth(2000);

          this.add
            .circle(x - label.width / 2 - 4, label.y - label.height / 2, 2.6, statusColor)
            .setStrokeStyle(1, 0x18181b)
            .setDepth(2001);

          return { sprite: sp, tag: label };
        }

        create() {
          // 1. Floor layer (swappable theme)
          const [fa, fb] = THEME_FLOOR[currentTheme];
          for (let y = 0; y < MAP_H; y++) {
            for (let x = 0; x < MAP_W; x++) {
              const inMeeting = x >= 14 && x <= 24 && y >= 1 && y <= 6;
              const inCafe = x >= 14 && x <= 24 && y >= 8 && y <= 13;
              const key = inMeeting
                ? "FLOOR_MEETING_WARM"
                : inCafe
                  ? "FLOOR_CAFE"
                  : (x + y) % 2 === 0
                    ? fa
                    : fb;
              const t = this.add
                .image(x * TILE + 16, y * TILE + 16, "tilesV2", IDX[key])
                .setDepth(0);
              if (!inMeeting && !inCafe) t.setData("themeable", true);
              this.floorTiles.push(t);
            }
          }

          // Team rug under Engineering cluster
          for (let y = 3; y <= 7; y++) {
            for (let x = 2; x <= 10; x++) {
              const rk =
                y === 7
                  ? x === 2
                    ? "RUG_GREEN_BL"
                    : x === 10
                      ? "RUG_GREEN_BR"
                      : "RUG_GREEN_BM"
                  : x === 2
                    ? "RUG_GREEN_L"
                    : x === 10
                      ? "RUG_GREEN_R"
                      : "RUG_GREEN_M";
              this.add.image(x * TILE + 16, y * TILE + 16, "tilesV2", IDX[rk]).setDepth(1);
            }
          }

          // Lounge woven terracotta rug
          for (let y = 10; y <= 12; y++) {
            for (let x = 15; x <= 19; x++) {
              const key =
                y === 12
                  ? x === 15
                    ? "RUG_RUST_BL"
                    : x === 19
                      ? "RUG_RUST_BR"
                      : "RUG_RUST_BM"
                  : x === 15
                    ? "RUG_RUST_L"
                    : x === 19
                      ? "RUG_RUST_R"
                      : "RUG_RUST_M";
              this.add.image(x * TILE + 16, y * TILE + 16, "tilesV2", IDX[key]).setDepth(1);
            }
          }

          // Welcome mat at entrance
          for (let x = 5; x <= 7; x++) {
            this.add
              .image(x * TILE + 16, 13 * TILE + 16, "tilesV2", IDX["WELCOME_MAT"])
              .setDepth(2);
          }

          // 2. Outer walls (with daylight windows, wall art, world map, whiteboard)
          for (let x = 0; x < MAP_W; x++) {
            const topKey =
              x === 3 || x === 7 || x === 11
                ? "WALL_WINDOW"
                : x === 5
                  ? "WALL_MAP_L"
                  : x === 6
                    ? "WALL_MAP_R"
                    : x === 9
                      ? "WALL_ART_A"
                      : x === 17
                        ? "WALL_WHITEBOARD_L"
                        : x === 18
                          ? "WALL_WHITEBOARD_R"
                          : x === 20
                            ? "WALL_WINDOW"
                            : "WALL_SOLID";
            this.putProp(x, 0, topKey, TILE);
            this.add.image(x * TILE + 16, TILE + 16, "tilesV2", IDX["SHADOW_WALL"]).setDepth(3);
            if (x < 5 || x > 7) this.putProp(x, MAP_H - 1, "WALL_CAP", MAP_H * TILE + 20);
          }
          for (let y = 1; y < MAP_H - 1; y++) {
            this.putProp(0, y, "WALL_CAP", MAP_H * TILE + 10);
            this.putProp(MAP_W - 1, y, "WALL_CAP", MAP_H * TILE + 10);
          }

          // 3. Glass-walled Meeting Room (top-right, clear animated sliding door at x=17..18, y=6)
          for (let y = 1; y <= 6; y++) this.putProp(14, y, "GLASS_V", (y + 1) * TILE - 1);
          for (let x = 14; x <= 24; x++) {
            if (x === 17 || x === 18) continue;
            this.putProp(x, 6, "GLASS_H", 7 * TILE);
          }
          this.doorSprites = [
            this.putProp(17, 6, doorOpen ? "DOOR_OPEN_L" : "DOOR_CLOSED_L", 7 * TILE),
            this.putProp(18, 6, doorOpen ? "DOOR_OPEN_R" : "DOOR_CLOSED_R", 7 * TILE),
          ];

          // Meeting room conference table (3×2) + chairs
          this.putProp(17, 3, "MEET_TL");
          this.putProp(18, 3, "MEET_TM");
          this.putProp(19, 3, "MEET_TR");
          this.putProp(17, 4, "MEET_BL");
          this.putProp(18, 4, "MEET_BM");
          this.putProp(19, 4, "MEET_BR");
          this.putProp(17, 2, "CHAIR_WOOD_D", 2 * TILE + 20);
          this.putProp(18, 2, "CHAIR_WOOD_D", 2 * TILE + 20);
          this.putProp(19, 2, "CHAIR_WOOD_D", 2 * TILE + 20);
          this.putProp(17, 5, "CHAIR_WOOD_U", 5 * TILE + 24);
          this.putProp(18, 5, "CHAIR_WOOD_U", 5 * TILE + 24);
          this.putProp(19, 5, "CHAIR_WOOD_U", 5 * TILE + 24);
          this.putProp(15, 2, "PLANT_A");
          this.putProp(22, 2, "PLANT_B");

          // Crisp unclipped room sign anchored on the glass partition (never collides with avatars)
          this.add
            .text(18.5 * TILE, 6 * TILE + 26, "Boardroom · Glass Private Room", {
              fontFamily: "system-ui, sans-serif",
              fontSize: "9.5px",
              fontStyle: "bold",
              color: "#1e3a8a",
              backgroundColor: "#ffffffee",
              padding: { x: 6, y: 2 },
              resolution: 2,
            })
            .setOrigin(0.5, 0)
            .setDepth(1500);

          // 4. Engineering Team Cluster (left side) with low blue dividers + bookshelves + lamp
          for (let x = 2; x <= 10; x++) {
            if (x === 6) continue;
            this.putProp(x, 8, "DIVIDER_BLUE", 8 * TILE + 22);
          }
          this.putProp(1, 1, "SHELF_L");
          this.putProp(2, 1, "SHELF_L");
          this.putProp(12, 1, "PLANT_A");
          this.putProp(1, 7, "LAMP_STAND");

          // Desk row 1 (facing south)
          this.putProp(3, 4, "DESK_L_MON");
          this.putProp(4, 4, "DESK_M_LAPTOP");
          this.putProp(5, 4, "DESK_R_NOTE");
          this.putProp(3, 5, "CHAIR_MOD_U", 5 * TILE + 18);
          this.putProp(4, 5, "CHAIR_MOD_U", 5 * TILE + 18);
          this.putProp(5, 5, "CHAIR_MOD_U", 5 * TILE + 18);

          // Desk row 2
          this.putProp(7, 4, "DESK_L_MON");
          this.putProp(8, 4, "DESK_M_LAPTOP");
          this.putProp(9, 4, "DESK_R_NOTE");
          this.putProp(7, 5, "CHAIR_MOD_U", 5 * TILE + 18);
          this.putProp(8, 5, "CHAIR_MOD_U", 5 * TILE + 18);
          this.putProp(9, 5, "CHAIR_MOD_U", 5 * TILE + 18);

          this.add
            .text(6.5 * TILE, 2.35 * TILE, "ENGINEERING", {
              fontFamily: "system-ui, sans-serif",
              fontSize: "9px",
              fontStyle: "bold",
              color: "#1d4ed8",
              backgroundColor: "#eff6ffe6",
              padding: { x: 6, y: 2 },
              resolution: 2,
            })
            .setOrigin(0.5, 0)
            .setDepth(1400);

          // 5. Reception Desk + Office Sign (bottom-left)
          this.putProp(5, 10, "DESK_PLAIN_L");
          this.putProp(6, 10, "DESK_PLAIN_M");
          this.putProp(7, 10, "DESK_PLAIN_R");
          this.putProp(3, 10, "PLANT_B");
          this.putProp(9, 10, "PLANT_A");
          this.add
            .text(6.5 * TILE, 9.2 * TILE, "NEARSPACE HQ · RECEPTION", {
              fontFamily: "system-ui, sans-serif",
              fontSize: "8.5px",
              fontStyle: "bold",
              color: "#5b4128",
              backgroundColor: "#fff8e8ee",
              padding: { x: 6, y: 2 },
              resolution: 2,
            })
            .setOrigin(0.5, 0)
            .setDepth(1400);

          // 6. Lounge & Cafeteria (bottom-right)
          // Café bar counters with espresso coffee machine, sink, plates & bottles
          this.putProp(15, 8, "COUNTER_COFFEE");
          this.putProp(16, 8, "COUNTER_SINK");
          this.putProp(17, 8, "COUNTER_PLATES");
          this.putProp(18, 8, "COUNTER_BOTTLES");
          this.putProp(19, 8, "COUNTER_M");
          this.putProp(21, 8, "PLANT_B");

          // Facing sofas around a round coffee table
          this.putProp(16, 10, "SOFA_RUST_L");
          this.putProp(17, 10, "SOFA_RUST_M");
          this.putProp(18, 10, "SOFA_RUST_R");
          this.putProp(17, 11, "ROUND_TABLE");
          this.putProp(16, 12, "SOFA_GREEN_L");
          this.putProp(17, 12, "SOFA_GREEN_M");
          this.putProp(18, 12, "SOFA_GREEN_R");
          this.putProp(21, 12, "LAMP_STAND");
          this.putProp(22, 11, "SHELF_M");

          // 7. Sample avatars demonstrating Y-sorting, idle animation, status dots & speaking ring!
          this.putAvatar(3, 5, 1, "Asha", 0x10b981, true, 3);
          this.putAvatar(8, 5, 2, "Rohan", 0x10b981, false, 3);
          this.putAvatar(18, 2, 4, "Maya", 0xef4444, true, 0);
          this.putAvatar(17, 5, 6, "Ben", 0x10b981, false, 3);
          this.putAvatar(16, 11, 8, "Priya", 0xf59e0b, false, 2);
          this.putAvatar(18, 11, 11, "Dev", 0x10b981, false, 1);

          // Controllable player avatar (walk with WASD/arrows to test Y-sorting & door!)
          const self = this.putAvatar(6, 11.5, 0, "You", 0x10b981, false, 3);
          this.me = { sprite: self.sprite, tag: self.tag, x: 6.5 * TILE, y: 12 * TILE, dir: "up" };

          // Camera fills 100% of window with no dead space (shows full top wall & bottom entrance)
          this.cameras.main.setBounds(0, 0, MAP_W * TILE, MAP_H * TILE);
          this.cameras.main.centerOn((MAP_W / 2) * TILE, (MAP_H / 2) * TILE);
          this.baseZoom = this.minFillZoom();
          this.applyZoom();
          this.scale.on("resize", () => this.applyZoom());

          const kb = this.input.keyboard!;
          this.cursors = kb.createCursorKeys();
          this.wasd = kb.addKeys("W,A,S,D") as typeof this.wasd;

          ctrlRef.current = {
            setTheme: (theme) => {
              currentTheme = theme;
              const [a, b] = THEME_FLOOR[theme];
              let i = 0;
              for (let y = 0; y < MAP_H; y++) {
                for (let x = 0; x < MAP_W; x++) {
                  const tile = this.floorTiles[i++];
                  if (tile?.getData("themeable")) {
                    tile.setFrame(tileId((x + y) % 2 === 0 ? a : b));
                  }
                }
              }
              setState((s) => ({ ...s, theme }));
            },
            setZoom: (delta) => {
              if (delta === "reset") userZoomOffset = 0;
              else userZoomOffset = Math.max(-1, Math.min(2, userZoomOffset + delta));
              this.applyZoom();
            },
            toggleDoor: () => {
              doorOpen = !doorOpen;
              this.doorSprites[0]?.setFrame(tileId(doorOpen ? "DOOR_OPEN_L" : "DOOR_CLOSED_L"));
              this.doorSprites[1]?.setFrame(tileId(doorOpen ? "DOOR_OPEN_R" : "DOOR_CLOSED_R"));
              setState((s) => ({ ...s, doorOpen }));
            },
          };
        }

        override update(_t: number, deltaMs: number) {
          const dt = Math.min(deltaMs, 80) / 1000;
          let vx = 0;
          let vy = 0;
          if (this.cursors.left.isDown || this.wasd.A.isDown) vx -= 1;
          if (this.cursors.right.isDown || this.wasd.D.isDown) vx += 1;
          if (this.cursors.up.isDown || this.wasd.W.isDown) vy -= 1;
          if (this.cursors.down.isDown || this.wasd.S.isDown) vy += 1;
          if (vx !== 0 || vy !== 0) {
            const len = Math.hypot(vx, vy);
            this.me.x = Math.max(
              TILE + 12,
              Math.min((MAP_W - 1) * TILE - 12, this.me.x + (vx / len) * 140 * dt),
            );
            this.me.y = Math.max(
              TILE + 12,
              Math.min((MAP_H - 1) * TILE - 8, this.me.y + (vy / len) * 140 * dt),
            );
            this.me.sprite.setPosition(this.me.x, this.me.y - 10).setDepth(this.me.y);
            this.me.tag.setPosition(this.me.x, this.me.y - 31);
            this.cameras.main.pan(this.me.x, this.me.y, 120, "Linear", true);
          }
        }
      }

      game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: hostRef.current,
        pixelArt: true,
        roundPixels: true,
        backgroundColor: "#2d2620",
        scale: { mode: Phaser.Scale.RESIZE, width: "100%", height: "100%" },
        scene: [SampleScene],
      });
    });

    return () => {
      destroyed = true;
      game?.destroy(true);
    };
  }, []);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#2d2620]">
      <div className="z-20 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/15 bg-zinc-900/95 px-4 py-2 text-xs text-white shadow">
        <div className="flex items-center gap-3">
          <Link href="/" className="text-white/70 hover:text-white">
            ← Home
          </Link>
          <span className="font-semibold">v2 Phase B — Sample Room Style Preview</span>
          <span className="hidden text-white/60 sm:inline">
            Kenney Roguelike Indoor (CC0) + custom 16×16 tiles (2× integer scale)
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-white/60">Theme:</span>
          {(["warm", "slate", "studio"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => ctrlRef.current?.setTheme(t)}
              className={`rounded-lg px-2.5 py-1 capitalize ${
                state.theme === t ? "bg-accent text-white" : "bg-white/10 hover:bg-white/20"
              }`}
            >
              {t}
            </button>
          ))}
          <button
            type="button"
            onClick={() => ctrlRef.current?.toggleDoor()}
            className="rounded-lg bg-white/10 px-2.5 py-1 hover:bg-white/20"
          >
            {state.doorOpen ? "Close door" : "Open door"}
          </button>
          <div className="flex items-center gap-1 rounded-lg bg-white/10 px-1.5 py-0.5">
            <button
              type="button"
              onClick={() => ctrlRef.current?.setZoom(-0.25)}
              className="px-1.5 py-0.5 hover:bg-white/10"
              aria-label="Zoom out"
            >
              −
            </button>
            <span className="w-10 text-center text-[11px]">{state.zoom.toFixed(1)}×</span>
            <button
              type="button"
              onClick={() => ctrlRef.current?.setZoom(0.25)}
              className="px-1.5 py-0.5 hover:bg-white/10"
              aria-label="Zoom in"
            >
              +
            </button>
          </div>
        </div>
      </div>
      <div ref={hostRef} className="relative min-h-0 flex-1" />
    </div>
  );
}
