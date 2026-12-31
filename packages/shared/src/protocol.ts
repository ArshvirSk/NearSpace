import { z } from "zod";
import { CHAT_MAX_LENGTH } from "./constants";

export const directionSchema = z.enum(["up", "down", "left", "right"]);
export const statusSchema = z.enum(["free", "busy", "away"]);

export const moveMessageSchema = z.object({
  seq: z.number().int().nonnegative(),
  x: z.number().finite(),
  y: z.number().finite(),
  direction: directionSchema,
  moving: z.boolean(),
});

export const chatMessageSchema = z.object({
  scope: z.enum(["office", "area"]),
  body: z.string().trim().min(1).max(CHAT_MAX_LENGTH),
});

export type MoveMessage = z.infer<typeof moveMessageSchema>;
export type ChatMessage = z.infer<typeof chatMessageSchema>;
export type Status = z.infer<typeof statusSchema>;
