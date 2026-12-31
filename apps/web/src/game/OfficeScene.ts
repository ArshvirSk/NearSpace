import Phaser from "phaser";
import type { Room } from "@colyseus/sdk";
import {
  AVATAR_COUNT,
  CONNECT_RADIUS,
  DEMO_BOT,
  MOVE_SEND_HZ,
  MSG,
  PLAYER_SPEED,
  TILE_SIZE,
  areaAt,
  findPath,
  moveWithSlide,
  officeMap,
  officeMapJson,
  zoneNameAt,
  type Direction,
  type MoveCorrection,
  type OfficeState,
  type Vec2,
} from "@nearspace/shared";
import type { GameBus } from "./events";

export interface SceneData {
  room: Room<OfficeState>;
  bus: GameBus;
  isDemo?: boolean;
}

/** Rows of the avatar sheet, in order. */
const DIR_ROW: Record<Direction, number> = { down: 0, left: 1, right: 2, up: 3 };
const SHEET_COLUMNS = AVATAR_COUNT * 3;
const frameOf = (avatarId: number, dir: Direction, step: number) =>
  DIR_ROW[dir] * SHEET_COLUMNS + avatarId * 3 + step;
/** How quickly remote avatars catch up with the server position (per second). */
const REMOTE_CATCHUP = 14;

interface Figure {
  sprite: Phaser.GameObjects.Sprite;
  label: Phaser.GameObjects.Text;
  avatarId: number;
  dir: Direction;
  moving: boolean;
}

export class OfficeScene extends Phaser.Scene {
  private room!: Room<OfficeState>;
  private bus!: GameBus;
  private isDemo = false;

  private me!: Figure;
  private proximityRing!: Phaser.GameObjects.Arc;
  private botPulse?: Phaser.GameObjects.Arc;
  private pos: Vec2 = { x: 0, y: 0 };
  private dir: Direction = "down";
  private epoch = 0;
  private seq = 0;
  private path: Vec2[] = [];
  private lastSentAt = 0;
  private lastSent = { x: NaN, y: NaN, moving: false, dir: "down" as Direction };
  private lastHudAt = 0;
  private keys!: Record<"W" | "A" | "S" | "D", Phaser.Input.Keyboard.Key>;
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private others = new Map<string, Figure>();
  private privateLabels = new Map<string, Phaser.GameObjects.Text>();

  constructor() {
    super("office");
  }

  init(data: SceneData) {
    this.room = data.room;
    this.bus = data.bus;
    this.isDemo = Boolean(data.isDemo);
  }

  preload() {
    this.load.tilemapTiledJSON("office", officeMapJson as unknown as object);
    this.load.image("tileset", "/assets/tileset.png");
    this.load.spritesheet("avatars", "/assets/avatars.png", {
      frameWidth: TILE_SIZE,
      frameHeight: TILE_SIZE,
    });
  }

  create() {
    const map = this.make.tilemap({ key: "office" });
    const tileset = map.addTilesetImage("office", "tileset");
    if (!tileset) throw new Error("tileset missing");
    for (const [depth, name] of ["floor", "walls", "furniture"].entries()) {
      map.createLayer(name, tileset, 0, 0)?.setDepth(depth);
    }

    // Subtle zone labels directly on the floor; private rooms also display live occupancy.
    for (const a of officeMap.areas) {
      const labelText = a.isPrivate ? `${a.name} · Private (0)` : a.name;
      const labelY = a.isPrivate
        ? a.y + 28
        : a.name === "Entrance"
          ? a.y + a.height - 32
          : a.y + 16;
      const t = this.add
        .text(a.x + a.width / 2, labelY, labelText, {
          fontFamily: "system-ui, sans-serif",
          fontSize: "12px",
          fontStyle: a.isPrivate ? "bold" : "normal",
          color: a.isPrivate ? "#1e3a8a" : "#4b5563",
          backgroundColor: a.isPrivate ? "#ffffffcc" : "#ffffff88",
          padding: { x: 6, y: 2 },
        })
        .setOrigin(0.5, 0)
        .setDepth(4);
      if (a.isPrivate) this.privateLabels.set(a.areaId, t);
    }

    // Labelled local audio bot for solo demo visitors (zero LiveKit minutes).
    if (this.isDemo) {
      this.botPulse = this.add
        .circle(DEMO_BOT.x, DEMO_BOT.y, 26, 0x10b981, 0.14)
        .setStrokeStyle(1.5, 0x10b981, 0.55)
        .setDepth(6);
      const bot = this.makeFigure(DEMO_BOT.name, DEMO_BOT.avatarId);
      bot.label.setStyle({ backgroundColor: "#0f766ee6", color: "#ffffff" });
      this.placeFigure(bot, DEMO_BOT.x, DEMO_BOT.y);
      this.tweens.add({
        targets: this.botPulse,
        scale: { from: 0.9, to: 1.9 },
        alpha: { from: 0.65, to: 0 },
        duration: 1800,
        repeat: -1,
        ease: "Sine.easeOut",
      });
    }

    // One walking animation per avatar and direction.
    for (let a = 0; a < AVATAR_COUNT; a++) {
      for (const dir of Object.keys(DIR_ROW) as Direction[]) {
        this.anims.create({
          key: `walk-${a}-${dir}`,
          frames: [0, 1, 0, 2].map((s) => ({ key: "avatars", frame: frameOf(a, dir, s) })),
          frameRate: 8,
          repeat: -1,
        });
      }
    }

    const self = this.room.state.players.get(this.room.sessionId);
    this.pos = { x: self?.x ?? officeMap.spawn.x, y: self?.y ?? officeMap.spawn.y };
    this.proximityRing = this.add
      .circle(this.pos.x, this.pos.y, CONNECT_RADIUS, 0x2f6fed, 0.04)
      .setStrokeStyle(1.5, 0x2f6fed, 0.25)
      .setDepth(5);
    this.me = this.makeFigure(self?.name ?? "You", self?.avatarId ?? 0);

    this.cameras.main.setBounds(0, 0, officeMap.widthPx, officeMap.heightPx);
    this.cameras.main.startFollow(this.me.sprite, true, 0.12, 0.12);
    this.cameras.main.setBackgroundColor("#1c1d1f");

    const kb = this.input.keyboard;
    if (!kb) throw new Error("keyboard input unavailable");
    kb.disableGlobalCapture();
    this.cursors = kb.createCursorKeys();
    this.keys = kb.addKeys("W,A,S,D") as typeof this.keys;

    // Click to move: walk along a tile path. Any key press cancels it.
    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      if (this.isTypingInInput()) return;
      this.path = findPath(officeMap, this.pos, { x: pointer.worldX, y: pointer.worldY });
    });

    // The server tells us when it disagrees with a move. We snap and use the new epoch.
    this.room.onMessage(MSG.moveCorrect, (fix: MoveCorrection) => {
      this.pos = { x: fix.x, y: fix.y };
      this.epoch = fix.epoch;
      this.path = [];
    });
    const offReconnect = this.bus.on("reconnected", () => {
      const p = this.room.state.players.get(this.room.sessionId);
      if (p) {
        this.pos = { x: p.x, y: p.y };
        this.dir = (p.direction as Direction) || "down";
      }
      this.path = [];
      this.lastSent = { x: NaN, y: NaN, moving: false, dir: this.dir };
    });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, offReconnect);
  }

  private makeFigure(name: string, avatarId: number): Figure {
    const sprite = this.add.sprite(0, 0, "avatars", frameOf(avatarId, "down", 0)).setDepth(10);
    const label = this.add
      .text(0, 0, name, {
        fontFamily: "system-ui, sans-serif",
        fontSize: "11px",
        color: "#ffffff",
        backgroundColor: "#00000088",
        padding: { x: 3, y: 1 },
      })
      .setOrigin(0.5, 1)
      .setDepth(11);
    return { sprite, label, avatarId, dir: "down", moving: false };
  }

  private placeFigure(f: Figure, x: number, y: number) {
    // The avatar's feet sit on (x, y); the sprite is drawn a little above it.
    f.sprite.setPosition(x, y - 6);
    f.label.setPosition(x, y - 26);
  }

  private show(f: Figure, dir: Direction, moving: boolean) {
    if (moving) {
      f.sprite.play({ key: `walk-${f.avatarId}-${dir}`, repeat: -1 }, true);
    } else {
      f.sprite.stop();
      f.sprite.setFrame(frameOf(f.avatarId, dir, 0));
    }
    f.dir = dir;
    f.moving = moving;
  }

  override update(time: number, deltaMs: number) {
    this.updateSelf(time, deltaMs);
    this.updateOthers(deltaMs);
    this.updateHud(time);
  }

  private isTypingInInput(): boolean {
    const el = document.activeElement;
    if (!(el instanceof HTMLElement)) return false;
    const tag = el.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
  }

  private updateSelf(time: number, deltaMs: number) {
    const dt = Math.min(deltaMs, 100) / 1000;
    const typing = this.isTypingInInput();
    let vx = 0;
    let vy = 0;
    if (!typing) {
      if (this.cursors.left.isDown || this.keys.A.isDown) vx -= 1;
      if (this.cursors.right.isDown || this.keys.D.isDown) vx += 1;
      if (this.cursors.up.isDown || this.keys.W.isDown) vy -= 1;
      if (this.cursors.down.isDown || this.keys.S.isDown) vy += 1;
    }

    if (vx !== 0 || vy !== 0) {
      this.path = [];
    } else if (this.path.length > 0) {
      const next = this.path[0]!;
      const dx = next.x - this.pos.x;
      const dy = next.y - this.pos.y;
      if (Math.hypot(dx, dy) < 3) {
        this.path.shift();
      } else {
        vx = dx;
        vy = dy;
      }
    }

    let moved = false;
    if (vx !== 0 || vy !== 0) {
      const len = Math.hypot(vx, vy);
      const before = this.pos;
      this.pos = moveWithSlide(
        officeMap,
        this.pos,
        (vx / len) * PLAYER_SPEED * dt,
        (vy / len) * PLAYER_SPEED * dt,
      );
      moved = this.pos.x !== before.x || this.pos.y !== before.y;
      if (!moved) this.path = []; // stuck against something
      this.dir = Math.abs(vx) > Math.abs(vy) ? (vx < 0 ? "left" : "right") : vy < 0 ? "up" : "down";
    }

    this.placeFigure(this.me, this.pos.x, this.pos.y);
    this.proximityRing.setPosition(this.pos.x, this.pos.y);
    this.proximityRing.setVisible(areaAt(officeMap, this.pos.x, this.pos.y) === "open");
    this.show(this.me, this.dir, moved);
    this.sendMove(time, moved);
  }

  /** At most MOVE_SEND_HZ per second, and only when something changed. */
  private sendMove(time: number, moving: boolean) {
    if (time - this.lastSentAt < 1000 / MOVE_SEND_HZ) return;
    const s = this.lastSent;
    const changed =
      s.x !== this.pos.x || s.y !== this.pos.y || s.moving !== moving || s.dir !== this.dir;
    if (!changed) return;
    this.room.send(MSG.move, {
      seq: this.seq++,
      epoch: this.epoch,
      x: this.pos.x,
      y: this.pos.y,
      direction: this.dir,
      moving,
    });
    this.lastSentAt = time;
    this.lastSent = { x: this.pos.x, y: this.pos.y, moving, dir: this.dir };
  }

  private updateOthers(deltaMs: number) {
    const players = this.room.state.players;
    const k = 1 - Math.exp(-(deltaMs / 1000) * REMOTE_CATCHUP);

    for (const [id, p] of players.entries()) {
      if (id === this.room.sessionId) continue;
      let f = this.others.get(id);
      if (!f) {
        f = this.makeFigure(p.name, p.avatarId);
        this.placeFigure(f, p.x, p.y);
        this.others.set(id, f);
      }
      const cx = f.sprite.x;
      const cy = f.sprite.y + 6;
      const far = Math.hypot(p.x - cx, p.y - cy) > 160;
      const nx = far ? p.x : cx + (p.x - cx) * k;
      const ny = far ? p.y : cy + (p.y - cy) * k;
      this.placeFigure(f, nx, ny);
      const dir = p.direction as Direction;
      const moving = p.moving || Math.hypot(p.x - nx, p.y - ny) > 1.5;
      if (dir !== f.dir || moving !== f.moving) this.show(f, dir, moving);
    }
    for (const [id, f] of this.others) {
      if (!players.has(id)) {
        f.sprite.destroy();
        f.label.destroy();
        this.others.delete(id);
      }
    }
  }

  private updateHud(time: number) {
    if (time - this.lastHudAt < 200) return;
    this.lastHudAt = time;
    // Update occupancy badges on private room labels.
    for (const a of officeMap.areas) {
      if (!a.isPrivate) continue;
      const label = this.privateLabels.get(a.areaId);
      if (!label) continue;
      let count = 0;
      for (const p of this.room.state.players.values()) {
        if (p.areaId === a.areaId) count += 1;
      }
      label.setText(`${a.name} · Private (${count})`);
    }
    const self = this.room.state.players.get(this.room.sessionId);
    this.bus.emit("hud", {
      x: Math.round(this.pos.x),
      y: Math.round(this.pos.y),
      zone: zoneNameAt(officeMap, this.pos.x, this.pos.y),
      areaId: self?.areaId ?? "open",
      people: this.room.state.players.size,
      others: [...this.others.values()].map((f) => ({
        x: Math.round(f.sprite.x),
        y: Math.round(f.sprite.y + 6),
      })),
    });
  }
}
