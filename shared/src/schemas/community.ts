import { z } from "zod";

export const COMMUNITY_NAME_MIN = 3;
export const COMMUNITY_NAME_MAX = 60;
export const COMMUNITY_DESCRIPTION_MAX = 500;

export const communityVisibilitySchema = z.enum(["PUBLIC", "PRIVATE"]);
export const communityEntrySchema = z.enum(["MEMBERS_ONLY", "APPROVAL"]);

export const createCommunitySchema = z.object({
  name: z.string().trim().min(COMMUNITY_NAME_MIN).max(COMMUNITY_NAME_MAX),
  description: z.string().trim().max(COMMUNITY_DESCRIPTION_MAX).optional(),
  visibility: communityVisibilitySchema.default("PUBLIC"),
});
export type CreateCommunityInput = z.infer<typeof createCommunitySchema>;

// Name and slug never change: the slug is the address people share.
export const updateCommunitySchema = z.object({
  description: z.string().trim().max(COMMUNITY_DESCRIPTION_MAX).optional(),
  visibility: communityVisibilitySchema.optional(),
});
export type UpdateCommunityInput = z.infer<typeof updateCommunitySchema>;

export const transferPresidencySchema = z.object({ userId: z.string().min(1) });
