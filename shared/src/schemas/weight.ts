import { z } from "zod";
import { MATCH_MINUTES } from "../constants.js";

export const weightLevelSchema = z.enum(["REGULAR", "GOOD", "STAR"]);
export type WeightLevel = z.infer<typeof weightLevelSchema>;

export const winnerRuleSchema = z.enum(["ALWAYS", "MAX_2_WINS"]);
export type WinnerRule = z.infer<typeof winnerRuleSchema>;

export const rotationModeSchema = z.enum(["AUTO", "MANUAL", "NONE"]);
export type RotationMode = z.infer<typeof rotationModeSchema>;

export const updateRoomRulesSchema = z.object({
  matchMinutes: z
    .number()
    .int()
    .min(MATCH_MINUTES.min)
    .max(MATCH_MINUTES.max)
    .optional(),
  winnerRule: winnerRuleSchema.optional(),
  maxStarsPerTeam: z.number().int().min(1).optional(),
  // When on, a freed slot is filled by the head of the waitlist without the organizer calling them.
  autoPromote: z.boolean().optional(),
  // After each match, with every team complete: swap players automatically, by hand, or not at all.
  rotationMode: rotationModeSchema.optional(),
  // Automatic mode: how many players each leaving team swaps (1 or 2).
  rotationSwapCount: z.number().int().min(1).max(2).optional(),
});
export type UpdateRoomRulesInput = z.infer<typeof updateRoomRulesSchema>;

export const weightItemSchema = z.object({
  playerId: z.string().min(1),
  level: weightLevelSchema,
});

export const putWeightsSchema = z.object({
  items: z.array(weightItemSchema).min(1),
});
export type PutWeightsInput = z.infer<typeof putWeightsSchema>;

// Manual redistribution: pairs of players that trade teams (1 for 1), applied in order.
export const swapTeamPlayersSchema = z.object({
  swaps: z
    .array(z.object({ playerId: z.string().min(1), withPlayerId: z.string().min(1) }))
    .min(1)
    .max(20),
});
export type SwapTeamPlayersInput = z.infer<typeof swapTeamPlayersSchema>;
