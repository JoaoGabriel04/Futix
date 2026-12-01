import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    community: { create: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    communityMember: { count: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
    room: { findMany: vi.fn() },
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
  },
}));
vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));

import { createCommunity, getCommunity, updateCommunity, archiveCommunity } from "./communities.service.js";

const community = (o: Record<string, unknown> = {}) => ({
  id: "c1", name: "Fut da Igreja", slug: "fut-da-igreja", description: null,
  visibility: "PUBLIC", verified: false, archivedAt: null, ...o,
});

beforeEach(() => {
  vi.resetAllMocks();
  prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) => fn(prismaMock));
  prismaMock.communityMember.updateMany.mockResolvedValue({ count: 0 });
  prismaMock.communityMember.count.mockResolvedValue(0);
  prismaMock.communityMember.findMany.mockResolvedValue([]);
  prismaMock.room.findMany.mockResolvedValue([]);
});

describe("createCommunity", () => {
  it("creates the community with the creator as active president", async () => {
    prismaMock.community.create.mockResolvedValue(community());
    await createCommunity("u1", { name: "Fut da Igreja", visibility: "PUBLIC" });
    const arg = prismaMock.community.create.mock.calls[0]![0];
    expect(arg.data.slug).toBe("fut-da-igreja");
    expect(arg.data.members.create).toMatchObject({ userId: "u1", role: "PRESIDENT", status: "ACTIVE" });
  });

  it("appends -2 when the slug is already taken", async () => {
    prismaMock.community.create
      .mockRejectedValueOnce(Object.assign(new Error("dup"), { code: "P2002" }))
      .mockResolvedValueOnce(community({ slug: "fut-da-igreja-2" }));
    await createCommunity("u1", { name: "Fut da Igreja", visibility: "PUBLIC" });
    expect(prismaMock.community.create.mock.calls[1]![0].data.slug).toBe("fut-da-igreja-2");
  });

  it("refuses the 6th community as president", async () => {
    prismaMock.communityMember.count.mockResolvedValue(5);
    await expect(createCommunity("u1", { name: "Mais uma", visibility: "PUBLIC" })).rejects.toMatchObject({
      code: "COMMUNITY_LIMIT", status: 400,
    });
    expect(prismaMock.community.create).not.toHaveBeenCalled();
  });
});

describe("getCommunity", () => {
  it("hides members and rooms of a private community from non-members", async () => {
    prismaMock.community.findUnique.mockResolvedValue(community({ visibility: "PRIVATE" }));
    prismaMock.communityMember.findUnique.mockResolvedValue(null);
    const view = await getCommunity("fut-da-igreja", "stranger");
    expect(view.members).toBeUndefined();
    expect(view.upcomingRooms).toBeUndefined();
    expect(view.myMembership).toBeNull();
    expect(prismaMock.room.findMany).not.toHaveBeenCalled();
  });

  it("shows rooms of a public community to anyone", async () => {
    prismaMock.community.findUnique.mockResolvedValue(community());
    prismaMock.communityMember.findUnique.mockResolvedValue(null);
    const view = await getCommunity("fut-da-igreja", "stranger");
    expect(view.upcomingRooms).toEqual([]);
  });

  it("404 when the community does not exist", async () => {
    prismaMock.community.findUnique.mockResolvedValue(null);
    await expect(getCommunity("nada", "u1")).rejects.toMatchObject({ code: "COMMUNITY_NOT_FOUND", status: 404 });
  });
});

describe("updateCommunity / archiveCommunity", () => {
  it("a coordinator cannot edit (403 NOT_PRESIDENT)", async () => {
    prismaMock.community.findUnique.mockResolvedValue(community());
    prismaMock.communityMember.findUnique.mockResolvedValue({ role: "COORDINATOR", status: "ACTIVE" });
    await expect(updateCommunity("u2", "fut-da-igreja", { description: "x" })).rejects.toMatchObject({
      code: "NOT_PRESIDENT", status: 403,
    });
  });

  it("the president edits and archives", async () => {
    prismaMock.community.findUnique.mockResolvedValue(community());
    prismaMock.communityMember.findUnique.mockResolvedValue({ role: "PRESIDENT", status: "ACTIVE" });
    prismaMock.community.update.mockResolvedValue(community());
    await updateCommunity("u1", "fut-da-igreja", { visibility: "PRIVATE" });
    expect(prismaMock.community.update.mock.calls[0]![0].data).toEqual({ visibility: "PRIVATE" });
    await archiveCommunity("u1", "fut-da-igreja");
    expect(prismaMock.community.update.mock.calls[1]![0].data.archivedAt).toBeInstanceOf(Date);
  });
});

describe("createCommunity limit is checked under a per-user lock", () => {
  it("takes an advisory lock for the creator before counting, so two simultaneous creations cannot both pass the limit", async () => {
    prismaMock.community.create.mockResolvedValue(community());
    await createCommunity("u1", { name: "Fut da Igreja", visibility: "PUBLIC" });
    const sql = (prismaMock.$executeRaw.mock.calls[0]![0] as TemplateStringsArray).join("?");
    expect(sql).toContain("pg_advisory_xact_lock");
    expect(prismaMock.$executeRaw.mock.invocationCallOrder[0]!).toBeLessThan(prismaMock.communityMember.count.mock.invocationCallOrder[0]!);
  });
});

describe("making a private community public", () => {
  it("approves the people who were waiting (they would have been approved anyway: anyone can join now)", async () => {
    prismaMock.community.findUnique.mockResolvedValue(community({ visibility: "PRIVATE" }));
    prismaMock.communityMember.findUnique.mockResolvedValue({ role: "PRESIDENT", status: "ACTIVE" });
    prismaMock.community.update.mockResolvedValue(community({ visibility: "PUBLIC" }));
    await updateCommunity("u1", "fut-da-igreja", { visibility: "PUBLIC" });
    expect(prismaMock.communityMember.updateMany.mock.calls[0]![0]).toMatchObject({
      where: { communityId: "c1", status: "PENDING" },
      data: { status: "ACTIVE" },
    });
  });

  it("does nothing to pending requests when it stays private or is not being changed", async () => {
    prismaMock.community.findUnique.mockResolvedValue(community({ visibility: "PRIVATE" }));
    prismaMock.communityMember.findUnique.mockResolvedValue({ role: "PRESIDENT", status: "ACTIVE" });
    prismaMock.community.update.mockResolvedValue(community());
    await updateCommunity("u1", "fut-da-igreja", { description: "x" });
    await updateCommunity("u1", "fut-da-igreja", { visibility: "PRIVATE" });
    expect(prismaMock.communityMember.updateMany).not.toHaveBeenCalled();
  });
});

describe("archiving twice", () => {
  it("does not overwrite the archive date of an already archived community", async () => {
    const when = new Date("2026-01-01");
    prismaMock.community.findUnique.mockResolvedValue(community({ archivedAt: when }));
    prismaMock.communityMember.findUnique.mockResolvedValue({ role: "PRESIDENT", status: "ACTIVE" });
    await archiveCommunity("u1", "fut-da-igreja");
    expect(prismaMock.community.update).not.toHaveBeenCalled();
  });
});
