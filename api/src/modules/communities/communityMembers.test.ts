import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock, releaseMock } = vi.hoisted(() => ({
  prismaMock: {
    community: { findUnique: vi.fn() },
    communityMember: {
      findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), count: vi.fn(),
    },
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
  },
  releaseMock: vi.fn(),
}));
vi.mock("../members/members.service.js", () => ({ releaseCommunityRooms: releaseMock }));

vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));

import {
  joinCommunity, decideRequest, leaveCommunity, removeCommunityMember, setCoordinator, transferPresidency,
} from "./communityMembers.service.js";

const comm = (o: Record<string, unknown> = {}) => ({ id: "c1", slug: "fut", visibility: "PUBLIC", archivedAt: null, ...o });
const mem = (userId: string, role: string, status = "ACTIVE"): { communityId: string; userId: string; role: string; status: string; decidedAt?: Date } => ({ communityId: "c1", userId, role, status });

/** findUnique on communityMember answers by userId from this map */
function members(map: Record<string, ReturnType<typeof mem> | null>) {
  prismaMock.communityMember.findUnique.mockImplementation(
    async ({ where }: { where: { communityId_userId: { userId: string } } }) => map[where.communityId_userId.userId] ?? null,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  releaseMock.mockResolvedValue(undefined);
  prismaMock.community.findUnique.mockResolvedValue(comm());
  prismaMock.communityMember.findMany.mockResolvedValue([]);
  prismaMock.communityMember.create.mockResolvedValue({});
  prismaMock.communityMember.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.communityMember.update.mockResolvedValue({});
  prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) => fn(prismaMock));
});

describe("joinCommunity", () => {
  it("public: enters ACTIVE at once", async () => {
    members({});
    await expect(joinCommunity("u1", "fut")).resolves.toEqual({ status: "ACTIVE" });
    expect(prismaMock.communityMember.create.mock.calls[0]![0].data).toMatchObject({ userId: "u1", role: "MEMBER", status: "ACTIVE" });
  });

  it("private: becomes PENDING", async () => {
    prismaMock.community.findUnique.mockResolvedValue(comm({ visibility: "PRIVATE" }));
    members({});
    await expect(joinCommunity("u1", "fut")).resolves.toEqual({ status: "PENDING" });
  });

  it("is idempotent when already a member", async () => {
    members({ u1: mem("u1", "MEMBER", "ACTIVE") });
    await expect(joinCommunity("u1", "fut")).resolves.toEqual({ status: "ACTIVE" });
    expect(prismaMock.communityMember.create).not.toHaveBeenCalled();
  });

  it("two simultaneous requests: the loser of the unique race gets the existing status, not a 500", async () => {
    prismaMock.community.findUnique.mockResolvedValue(comm({ visibility: "PRIVATE" }));
    prismaMock.communityMember.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(mem("u1", "MEMBER", "PENDING"));
    prismaMock.communityMember.create.mockRejectedValue(Object.assign(new Error("dup"), { code: "P2002" }));
    await expect(joinCommunity("u1", "fut")).resolves.toEqual({ status: "PENDING" });
  });

  it("someone REMOVED cannot come back (403), but LEFT can ask again", async () => {
    members({ u1: mem("u1", "MEMBER", "REMOVED") });
    await expect(joinCommunity("u1", "fut")).rejects.toMatchObject({ code: "REMOVED_FROM_COMMUNITY", status: 403 });
    members({ u2: mem("u2", "MEMBER", "LEFT") });
    await expect(joinCommunity("u2", "fut")).resolves.toEqual({ status: "ACTIVE" });
  });

  it("archived community: 400", async () => {
    prismaMock.community.findUnique.mockResolvedValue(comm({ archivedAt: new Date() }));
    await expect(joinCommunity("u1", "fut")).rejects.toMatchObject({ code: "COMMUNITY_ARCHIVED" });
  });
});

describe("decideRequest", () => {
  it("coordinator approves a pending request", async () => {
    members({ coord: mem("coord", "COORDINATOR"), u1: mem("u1", "MEMBER", "PENDING") });
    await decideRequest("coord", "fut", "u1", "APPROVE");
    expect(prismaMock.communityMember.updateMany.mock.calls[0]![0]).toMatchObject({
      where: { communityId: "c1", userId: "u1", status: "PENDING" },
      data: { status: "ACTIVE" },
    });
  });

  it("approving twice does not error", async () => {
    members({ coord: mem("coord", "COORDINATOR"), u1: mem("u1", "MEMBER", "ACTIVE") });
    prismaMock.communityMember.updateMany.mockResolvedValue({ count: 0 });
    await expect(decideRequest("coord", "fut", "u1", "APPROVE")).resolves.toBeUndefined();
  });

  it("a plain member cannot decide (403)", async () => {
    members({ m: mem("m", "MEMBER"), u1: mem("u1", "MEMBER", "PENDING") });
    await expect(decideRequest("m", "fut", "u1", "APPROVE")).rejects.toMatchObject({ code: "NOT_COMMUNITY_STAFF" });
  });
});

describe("leaveCommunity", () => {
  it("the president cannot leave without transferring", async () => {
    members({ p: mem("p", "PRESIDENT") });
    await expect(leaveCommunity("p", "fut")).rejects.toMatchObject({ code: "PRESIDENT_MUST_TRANSFER", status: 400 });
  });
  it("a member leaves", async () => {
    members({ u1: mem("u1", "MEMBER") });
    await leaveCommunity("u1", "fut");
    expect(prismaMock.communityMember.updateMany.mock.calls[0]![0].data).toMatchObject({ status: "LEFT" });
  });
});

describe("removeCommunityMember", () => {
  it("a coordinator cannot remove another coordinator or the president (403)", async () => {
    members({ c1u: mem("c1u", "COORDINATOR"), c2u: mem("c2u", "COORDINATOR"), p: mem("p", "PRESIDENT") });
    await expect(removeCommunityMember("c1u", "fut", "c2u")).rejects.toMatchObject({ status: 403 });
    await expect(removeCommunityMember("c1u", "fut", "p")).rejects.toMatchObject({ status: 403 });
  });
  it("a coordinator removes a member; the president removes a coordinator", async () => {
    members({ c1u: mem("c1u", "COORDINATOR"), m: mem("m", "MEMBER"), p: mem("p", "PRESIDENT"), c2u: mem("c2u", "COORDINATOR") });
    await removeCommunityMember("c1u", "fut", "m");
    await removeCommunityMember("p", "fut", "c2u");
    expect(prismaMock.communityMember.updateMany).toHaveBeenCalledTimes(2);
  });
});

describe("setCoordinator", () => {
  it("a coordinator cannot promote themself (403 NOT_PRESIDENT)", async () => {
    members({ c1u: mem("c1u", "COORDINATOR") });
    await expect(setCoordinator("c1u", "fut", "c1u", true)).rejects.toMatchObject({ code: "NOT_PRESIDENT" });
  });
  it("refuses the 11th coordinator", async () => {
    members({ p: mem("p", "PRESIDENT"), m: mem("m", "MEMBER") });
    prismaMock.communityMember.count.mockResolvedValue(10);
    await expect(setCoordinator("p", "fut", "m", true)).rejects.toMatchObject({ code: "COORDINATOR_LIMIT" });
  });
  it("promotes", async () => {
    members({ p: mem("p", "PRESIDENT"), m: mem("m", "MEMBER") });
    prismaMock.communityMember.count.mockResolvedValue(0);
    await setCoordinator("p", "fut", "m", true);
    expect(prismaMock.communityMember.updateMany.mock.calls[0]![0].data).toEqual({ role: "COORDINATOR" });
  });
});

describe("transferPresidency", () => {
  it("swaps roles in one transaction with conditional updates: demote the president first, then promote the target", async () => {
    members({ p: mem("p", "PRESIDENT"), m: mem("m", "MEMBER") });
    await transferPresidency("p", "fut", "m");
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    const calls = prismaMock.communityMember.updateMany.mock.calls.map((c) => c[0]);
    expect(calls[0]).toMatchObject({ where: { userId: "p", role: "PRESIDENT", status: "ACTIVE" }, data: { role: "COORDINATOR" } });
    expect(calls[1]).toMatchObject({ where: { userId: "m", status: "ACTIVE" }, data: { role: "PRESIDENT" } });
  });

  it("a concurrent transfer that already demoted the president fails instead of creating two presidents", async () => {
    members({ p: mem("p", "PRESIDENT"), m: mem("m", "MEMBER") });
    prismaMock.communityMember.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(transferPresidency("p", "fut", "m")).rejects.toMatchObject({ code: "TRANSFER_CONFLICT" });
    expect(prismaMock.communityMember.updateMany).toHaveBeenCalledTimes(1);
  });

  it("if the target left meanwhile (promotion matches nothing) the transfer fails and rolls back", async () => {
    members({ p: mem("p", "PRESIDENT"), m: mem("m", "MEMBER") });
    prismaMock.communityMember.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    await expect(transferPresidency("p", "fut", "m")).rejects.toMatchObject({ code: "TRANSFER_CONFLICT" });
  });

  it("leave and remove never touch a row that holds the PRESIDENT role", async () => {
    members({ u1: mem("u1", "MEMBER"), c: mem("c", "COORDINATOR"), m: mem("m", "MEMBER") });
    await leaveCommunity("u1", "fut");
    await removeCommunityMember("c", "fut", "m");
    for (const call of prismaMock.communityMember.updateMany.mock.calls) {
      expect(call[0].where.role).toEqual({ not: "PRESIDENT" });
    }
  });
  it("target must be an active member and not the president", async () => {
    members({ p: mem("p", "PRESIDENT"), x: mem("x", "MEMBER", "PENDING") });
    await expect(transferPresidency("p", "fut", "x")).rejects.toMatchObject({ code: "INVALID_TARGET" });
    await expect(transferPresidency("p", "fut", "p")).rejects.toMatchObject({ code: "INVALID_TARGET" });
  });
});

describe("leaving or being removed frees the places in the community's future rooms", () => {
  it("leaving releases the person's places (actor = the person)", async () => {
    members({ u1: mem("u1", "MEMBER") });
    await leaveCommunity("u1", "fut");
    expect(releaseMock).toHaveBeenCalledWith("c1", "u1", "u1");
  });

  it("removing releases the removed person's places (actor = whoever removed)", async () => {
    members({ c: mem("c", "COORDINATOR"), m: mem("m", "MEMBER") });
    await removeCommunityMember("c", "fut", "m");
    expect(releaseMock).toHaveBeenCalledWith("c1", "m", "c");
  });

  it("nothing is released when the update matched no row (e.g. a transfer of the presidency won the race)", async () => {
    members({ u1: mem("u1", "MEMBER"), c: mem("c", "COORDINATOR"), m: mem("m", "MEMBER") });
    prismaMock.communityMember.updateMany.mockResolvedValue({ count: 0 });
    await leaveCommunity("u1", "fut");
    await removeCommunityMember("c", "fut", "m");
    expect(releaseMock).not.toHaveBeenCalled();
  });

  it("a failure while releasing rooms does not undo the removal (it is logged, not thrown)", async () => {
    members({ c: mem("c", "COORDINATOR"), m: mem("m", "MEMBER") });
    releaseMock.mockRejectedValue(new Error("boom"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(removeCommunityMember("c", "fut", "m")).resolves.toBeUndefined();
  });
});

describe("a rejected person cannot ask again at once (cooldown)", () => {
  const rejected = (hoursAgo: number) => ({
    ...mem("u1", "MEMBER", "REJECTED"),
    decidedAt: new Date(Date.now() - hoursAgo * 3600_000),
  });

  it("asking again 1 hour after a rejection is refused with 429 REQUEST_COOLDOWN", async () => {
    prismaMock.community.findUnique.mockResolvedValue(comm({ visibility: "PRIVATE" }));
    members({ u1: rejected(1) });
    await expect(joinCommunity("u1", "fut")).rejects.toMatchObject({ code: "REQUEST_COOLDOWN", status: 429 });
    expect(prismaMock.communityMember.updateMany).not.toHaveBeenCalled();
  });

  it("after 24 hours it can ask again", async () => {
    prismaMock.community.findUnique.mockResolvedValue(comm({ visibility: "PRIVATE" }));
    members({ u1: rejected(25) });
    await expect(joinCommunity("u1", "fut")).resolves.toEqual({ status: "PENDING" });
  });

  it("someone who LEFT on their own is not subject to the cooldown", async () => {
    members({ u1: { ...mem("u1", "MEMBER", "LEFT"), decidedAt: new Date() } });
    await expect(joinCommunity("u1", "fut")).resolves.toEqual({ status: "ACTIVE" });
  });
});

describe("limits are checked under a lock (no overshoot by concurrent requests)", () => {
  it("setCoordinator takes the community row lock before counting", async () => {
    members({ p: mem("p", "PRESIDENT"), m: mem("m", "MEMBER") });
    prismaMock.communityMember.count.mockResolvedValue(0);
    await setCoordinator("p", "fut", "m", true);
    const sql = (prismaMock.$executeRaw.mock.calls[0]![0] as TemplateStringsArray).join("?");
    expect(sql).toContain('"Community"');
    expect(sql).toContain("FOR UPDATE");
  });
});
