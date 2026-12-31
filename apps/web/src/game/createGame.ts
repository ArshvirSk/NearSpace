import Phaser from "phaser";
import { OfficeScene, type SceneData } from "./OfficeScene";

/** Starts the game inside `parent`. Call `game.destroy(true)` to stop it. */
export function createGame(parent: HTMLElement, data: SceneData): Phaser.Game {
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    pixelArt: true,
    roundPixels: true,
    scale: { mode: Phaser.Scale.RESIZE, width: "100%", height: "100%" },
    scene: [],
  });
  game.scene.add("office", OfficeScene, true, data);
  return game;
}
