import Phaser from "phaser";

export interface HighlightSpritePart {
  textureKey: string;
  frame: number | string;
  x: number;
  y: number;
  scale?: number;
  originX?: number;
  originY?: number;
  depth: number;
}

export type HighlightTarget =
  | { mode: "silhouette"; color: number; part: HighlightSpritePart }
  | { mode: "multi-tile"; color: number; parts: HighlightSpritePart[] }
  | {
      mode: "sub-rect";
      color: number;
      rect: { x: number; y: number; w: number; h: number };
      depth: number;
    };

const OUTLINE_OFFSETS: readonly [number, number][] = [
  [-1.5, 0],
  [1.5, 0],
  [0, -1.5],
  [0, 1.5],
];

/**
 * Unified pixel-art hover highlight supporting 3 modes:
 * - `silhouette`: 4 offset `setTintFill(color)` clones behind a top-layer exact copy.
 * - `multi-tile`: all offset clones behind all original frames so multi-tile furniture
 *   (sofas, whiteboards) gets one seamless outer outline with zero internal seams.
 * - `sub-rect`: crisp pixel-art L-shaped corner brackets + subtle pulsing 0.12 alpha inner tint
 *   for embedded countertop props (espresso machine, snack tray).
 */
export class InteractableHighlight {
  private outlinePool: Phaser.GameObjects.Image[] = [];
  private topPool: Phaser.GameObjects.Image[] = [];
  private graphics: Phaser.GameObjects.Graphics;
  private activeTarget: HighlightTarget | null = null;
  private reducedMotion = false;

  constructor(private readonly scene: Phaser.Scene) {
    this.graphics = scene.add.graphics().setVisible(false);
  }

  setReducedMotion(reduced: boolean) {
    this.reducedMotion = reduced;
  }

  private acquireOutline(index: number): Phaser.GameObjects.Image {
    let img = this.outlinePool[index];
    if (!img) {
      img = this.scene.add.image(0, 0, "tilesV2", 0).setVisible(false);
      this.outlinePool[index] = img;
    }
    return img;
  }

  private acquireTop(index: number): Phaser.GameObjects.Image {
    let img = this.topPool[index];
    if (!img) {
      img = this.scene.add.image(0, 0, "tilesV2", 0).setVisible(false);
      this.topPool[index] = img;
    }
    return img;
  }

  clear() {
    this.activeTarget = null;
    for (const img of this.outlinePool) img.setVisible(false);
    for (const img of this.topPool) img.setVisible(false);
    this.graphics.clear().setVisible(false);
  }

  show(target: HighlightTarget, time = 0) {
    this.activeTarget = target;
    if (target.mode === "sub-rect") {
      for (const img of this.outlinePool) img.setVisible(false);
      for (const img of this.topPool) img.setVisible(false);
      this.drawSubRect(target.rect, target.color, target.depth, time);
      return;
    }

    this.graphics.clear().setVisible(false);
    const parts = target.mode === "silhouette" ? [target.part] : target.parts;
    let maxDepth = 0;
    for (const p of parts) {
      if (p.depth > maxDepth) maxDepth = p.depth;
    }
    const outlineDepth = maxDepth + 0.1;
    const topDepth = maxDepth + 0.2;

    let outlineIdx = 0;
    for (const p of parts) {
      const scale = p.scale ?? 1;
      const ox = p.originX ?? 0.5;
      const oy = p.originY ?? 0.5;
      for (const [dx, dy] of OUTLINE_OFFSETS) {
        const clone = this.acquireOutline(outlineIdx++);
        clone
          .setTexture(p.textureKey, p.frame)
          .setOrigin(ox, oy)
          .setScale(scale)
          .setPosition(p.x + dx, p.y + dy)
          .setTint(target.color)
          .setTintMode(Phaser.TintModes.FILL)
          .setAlpha(0.95)
          .setDepth(outlineDepth)
          .setVisible(true);
      }
    }
    for (let i = outlineIdx; i < this.outlinePool.length; i++) {
      this.outlinePool[i]!.setVisible(false);
    }

    for (let i = 0; i < parts.length; i++) {
      const p = parts[i]!;
      const top = this.acquireTop(i);
      top
        .setTexture(p.textureKey, p.frame)
        .setOrigin(p.originX ?? 0.5, p.originY ?? 0.5)
        .setScale(p.scale ?? 1)
        .setPosition(p.x, p.y)
        .clearTint()
        .setAlpha(1)
        .setDepth(topDepth)
        .setVisible(true);
    }
    for (let i = parts.length; i < this.topPool.length; i++) {
      this.topPool[i]!.setVisible(false);
    }
  }

  /** Keeps pulsing sub-rect tint smooth each frame without reallocating anything. */
  update(time: number) {
    if (this.activeTarget?.mode === "sub-rect") {
      this.drawSubRect(
        this.activeTarget.rect,
        this.activeTarget.color,
        this.activeTarget.depth,
        time,
      );
    }
  }

  private drawSubRect(
    rect: { x: number; y: number; w: number; h: number },
    color: number,
    depth: number,
    time: number,
  ) {
    const g = this.graphics;
    g.clear().setVisible(true).setDepth(depth);

    const pulseAlpha = this.reducedMotion ? 0.12 : 0.12 + Math.sin(time * 0.006) * 0.04;
    g.fillStyle(color, pulseAlpha);
    g.fillRect(rect.x, rect.y, rect.w, rect.h);

    // Crisp 2px pixel-art L-shaped corner brackets
    const arm = Math.min(5, Math.floor(Math.min(rect.w, rect.h) / 3));
    const t = 2;
    const x0 = Math.round(rect.x);
    const y0 = Math.round(rect.y);
    const x1 = Math.round(rect.x + rect.w);
    const y1 = Math.round(rect.y + rect.h);

    g.fillStyle(color, 0.96);
    // Top-left
    g.fillRect(x0, y0, arm, t);
    g.fillRect(x0, y0, t, arm);
    // Top-right
    g.fillRect(x1 - arm, y0, arm, t);
    g.fillRect(x1 - t, y0, t, arm);
    // Bottom-left
    g.fillRect(x0, y1 - t, arm, t);
    g.fillRect(x0, y1 - arm, t, arm);
    // Bottom-right
    g.fillRect(x1 - arm, y1 - t, arm, t);
    g.fillRect(x1 - t, y1 - arm, t, arm);
  }
}
