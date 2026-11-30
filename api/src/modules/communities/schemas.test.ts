import { describe, it, expect } from "vitest";
import { createCommunitySchema, createRoomSchema } from "@fut/shared";

const room = {
  title: "Terça",
  location: "Quadra",
  startsAt: new Date(Date.now() + 86400000).toISOString(),
  lineSlots: 8,
  teamSize: 4,
  goalkeeperSlots: 2,
  playRole: "LINE",
};

describe("createCommunitySchema", () => {
  it("rejects names shorter than 3 and longer than 60", () => {
    expect(createCommunitySchema.safeParse({ name: "ab" }).success).toBe(false);
    expect(createCommunitySchema.safeParse({ name: "a".repeat(61) }).success).toBe(false);
  });
  it("accepts 3 and 60 characters and defaults to PUBLIC", () => {
    expect(createCommunitySchema.parse({ name: "abc" }).visibility).toBe("PUBLIC");
    expect(createCommunitySchema.safeParse({ name: "a".repeat(60) }).success).toBe(true);
  });
  it("rejects an unknown visibility", () => {
    expect(createCommunitySchema.safeParse({ name: "abc", visibility: "SECRET" }).success).toBe(false);
  });
});

describe("createRoomSchema (community fields)", () => {
  it("accepts a room without community, as before", () => {
    expect(createRoomSchema.safeParse(room).success).toBe(true);
  });
  it("accepts communityId with communityEntry and rejects an invalid entry", () => {
    expect(createRoomSchema.safeParse({ ...room, communityId: "c1", communityEntry: "MEMBERS_ONLY" }).success).toBe(true);
    expect(createRoomSchema.safeParse({ ...room, communityId: "c1", communityEntry: "ANY" }).success).toBe(false);
  });
});
