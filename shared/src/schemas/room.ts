import { z } from "zod";

// Upper bounds keep absurd values (1e308, 99999999999999999999) out of the database and
// out of the UI; a real racha never gets near them.
const LINE_SLOTS_MAX = 100;
const TEAM_SIZE_MAX = 25;
const GOALKEEPER_SLOTS_MAX = 10;

export const createRoomSchema = z.object({
  title: z.string().trim().min(1).max(100),
  location: z.string().trim().min(1).max(200),
  startsAt: z.string().datetime(),
  lineSlots: z.number().int().min(2).max(LINE_SLOTS_MAX),
  teamSize: z.number().int().min(1).max(TEAM_SIZE_MAX),
  goalkeeperSlots: z.number().int().min(0).max(GOALKEEPER_SLOTS_MAX),
  requireApproval: z.boolean().default(true),
  playRole: z.enum(["LINE", "GOALKEEPER"]),
  // Official room of a community. `communityEntry` only makes sense with `communityId`
  // (checked in the service, which also checks the creator is staff of that community).
  communityId: z.string().min(1).optional(),
  communityEntry: z.enum(["MEMBERS_ONLY", "APPROVAL"]).optional(),
});

export type CreateRoomInput = z.infer<typeof createRoomSchema>;

export const updateRoomSchema = z.object({
  title: z.string().trim().min(1).max(100).optional(),
  location: z.string().trim().min(1).max(200).optional(),
  startsAt: z.string().datetime().optional(),
  lineSlots: z.number().int().min(2).max(LINE_SLOTS_MAX).optional(),
  teamSize: z.number().int().min(1).max(TEAM_SIZE_MAX).optional(),
  goalkeeperSlots: z.number().int().min(0).max(GOALKEEPER_SLOTS_MAX).optional(),
  requireApproval: z.boolean().optional(),
});

export type UpdateRoomInput = z.infer<typeof updateRoomSchema>;

// "Remarcar": a finished room played again on a new date. Everything else is copied from it.
export const rescheduleRoomSchema = z.object({
  startsAt: z.string().datetime(),
  title: z.string().trim().min(1).max(100).optional(),
  location: z.string().trim().min(1).max(200).optional(),
});
export type RescheduleRoomInput = z.infer<typeof rescheduleRoomSchema>;
