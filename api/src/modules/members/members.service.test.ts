import { describe, it, expect, vi, beforeEach } from "vitest";
import type { RoomMember } from "@prisma/client";

// ── mock prisma ────────────────────────────────────────────────────────────────
// vi.hoisted() runs before module imports, ensuring the mock objects exist
// by the time vi.mock's factory is executed. This is required for ESM.

const { prismaMock } = vi.hoisted(() => {
  const prismaMock = {
    room: {
      findUnique: vi.fn(),
    },
    roomMember: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      count: vi.fn(),
      findMany: vi.fn(),
      aggregate: vi.fn(),
      updateMany: vi.fn(),
    },
    memberAuditLog: { create: vi.fn() },
    match: { findFirst: vi.fn() },
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
  };

  return { prismaMock };
});

// Services run their writes inside prisma.$transaction(async (tx) => ...). For the simple
// single-table tests the transaction client can simply be the mock itself.
const passthroughTransaction = () =>
  prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) =>
    fn(prismaMock),
  );

vi.mock("../../lib/prisma.js", () => ({
  prisma: prismaMock,
}));

// Import service AFTER vi.mock declaration so the module receives the mocked prisma.
import {
  joinRoom,
  leaveRoom,
  approveMember,
  rejectMember,
  promoteMember,
  addCoOrganizer,
  removeCoOrganizer,
  removeMember,
  markAbsent,
  substitutePlayer,
} from "./members.service.js";

// ── shared fixtures ────────────────────────────────────────────────────────────

const FAKE_OPEN_ROOM = {
  id: "room-1",
  status: "OPEN",
  lineSlots: 10,
  goalkeeperSlots: 2,
  requireApproval: true,
  autoPromote: true,
} as unknown as {
  id: string;
  status: string;
  lineSlots: number;
  goalkeeperSlots: number;
  requireApproval: boolean;
  autoPromote: boolean;
};

const fakeMember = (overrides: Partial<RoomMember & { room: unknown }> = {}): RoomMember & { room: unknown } =>
  ({
    id: "member-1",
    roomId: "room-1",
    userId: "user-1",
    role: "PLAYER",
    status: "PENDING",
    playRole: "LINE",
    waitlistPosition: null,
    requestedAt: new Date(),
    decidedAt: null,
    decidedById: null,
    invitedById: null,
    room: { status: "OPEN", lineSlots: 10, goalkeeperSlots: 2 },
    ...overrides,
  }) as unknown as RoomMember & { room: unknown };

// ══════════════════════════════════════════════════════════════════════════════
// Regra 3 — joinRoom
// ══════════════════════════════════════════════════════════════════════════════

describe("joinRoom — Regra 3", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    passthroughTransaction();
  });

  // Test 1: sala não OPEN → ROOM_NOT_OPEN
  it("throws ROOM_NOT_OPEN (400) when the room status is not OPEN", async () => {
    prismaMock.room.findUnique.mockResolvedValue({ id: "room-1", status: "LOCKED", requireApproval: true });

    await expect(joinRoom("user-1", "room-1", { playRole: "LINE" })).rejects.toMatchObject({
      code: "ROOM_NOT_OPEN",
      status: 400,
    });

    expect(prismaMock.roomMember.create).not.toHaveBeenCalled();
  });

  // Test 2: usuário já membro → ALREADY_MEMBER
  it("throws ALREADY_MEMBER (409) when the user is already a member", async () => {
    prismaMock.room.findUnique.mockResolvedValue(FAKE_OPEN_ROOM);
    prismaMock.roomMember.findFirst.mockResolvedValue(fakeMember());

    await expect(joinRoom("user-1", "room-1", { playRole: "LINE" })).rejects.toMatchObject({
      code: "ALREADY_MEMBER",
      status: 409,
    });

    expect(prismaMock.roomMember.create).not.toHaveBeenCalled();
  });

  // Test 3: válido → cria membro PENDING
  it("creates a PENDING PLAYER member with the given playRole", async () => {
    const created = fakeMember({ status: "PENDING", role: "PLAYER", playRole: "LINE" });
    prismaMock.room.findUnique.mockResolvedValue(FAKE_OPEN_ROOM);
    prismaMock.roomMember.findFirst.mockResolvedValue(null);
    prismaMock.roomMember.create.mockResolvedValue(created);

    const result = await joinRoom("user-1", "room-1", { playRole: "LINE" });

    expect(prismaMock.roomMember.create).toHaveBeenCalledTimes(1);
    expect(prismaMock.roomMember.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          roomId: "room-1",
          userId: "user-1",
          role: "PLAYER",
          status: "PENDING",
          playRole: "LINE",
        }),
      }),
    );
    expect(result).toEqual(created);
  });

  // requireApproval=false: o pedido não fica PENDING, entra direto respeitando as vagas
  it("without approval: confirms right away when the role has a free slot", async () => {
    prismaMock.room.findUnique.mockResolvedValue({ ...FAKE_OPEN_ROOM, requireApproval: false });
    prismaMock.roomMember.findFirst.mockResolvedValue(null);
    prismaMock.roomMember.count.mockResolvedValue(3); // 3 < 10
    prismaMock.roomMember.create.mockImplementation(({ data }: { data: object }) => Promise.resolve(data));

    const result = await joinRoom("user-1", "room-1", { playRole: "LINE" });

    expect(result).toMatchObject({ status: "CONFIRMED", waitlistPosition: null });
  });

  it("without approval: goes to the end of the waitlist when the role is full", async () => {
    prismaMock.room.findUnique.mockResolvedValue({ ...FAKE_OPEN_ROOM, requireApproval: false });
    prismaMock.roomMember.findFirst.mockResolvedValue(null);
    prismaMock.roomMember.count.mockResolvedValue(10); // 10 === 10 slots
    prismaMock.roomMember.aggregate.mockResolvedValue({ _max: { waitlistPosition: 2 } });
    prismaMock.roomMember.create.mockImplementation(({ data }: { data: object }) => Promise.resolve(data));

    const result = await joinRoom("user-1", "room-1", { playRole: "LINE" });

    expect(result).toMatchObject({ status: "WAITLIST", waitlistPosition: 3 });
  });

  it("takes the room lock before reading vacancies (serialises concurrent joins)", async () => {
    prismaMock.room.findUnique.mockResolvedValue(FAKE_OPEN_ROOM);
    prismaMock.roomMember.findFirst.mockResolvedValue(null);
    prismaMock.roomMember.create.mockResolvedValue(fakeMember());

    await joinRoom("user-1", "room-1", { playRole: "LINE" });

    expect(prismaMock.$executeRaw).toHaveBeenCalledTimes(1);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Regra 9 — leaveRoom
// ══════════════════════════════════════════════════════════════════════════════

describe("leaveRoom — Regra 9", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    passthroughTransaction();
  });

  // Test 4: organizador não pode sair → ORGANIZER_CANNOT_LEAVE
  it("throws ORGANIZER_CANNOT_LEAVE (403) when the user is an ORGANIZER", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue(
      fakeMember({ role: "ORGANIZER", status: "CONFIRMED" }),
    );

    await expect(leaveRoom("user-1", "room-1")).rejects.toMatchObject({
      code: "ORGANIZER_CANNOT_LEAVE",
      status: 403,
    });

    expect(prismaMock.roomMember.delete).not.toHaveBeenCalled();
    expect(prismaMock.roomMember.update).not.toHaveBeenCalled();
  });

  // Test 5: PENDING → deleta
  it("deletes the RoomMember when status is PENDING", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue(
      fakeMember({ status: "PENDING", role: "PLAYER", room: { status: "OPEN" } }),
    );
    prismaMock.roomMember.delete.mockResolvedValue(undefined);

    await leaveRoom("user-1", "room-1");

    expect(prismaMock.roomMember.delete).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "member-1" } }),
    );
    expect(prismaMock.roomMember.update).not.toHaveBeenCalled();
  });

  // Test 6: CONFIRMED → atualiza para LEFT
  it("updates status to LEFT when member is CONFIRMED", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue(
      fakeMember({ status: "CONFIRMED", role: "PLAYER", room: { status: "OPEN" } }),
    );
    prismaMock.roomMember.update.mockResolvedValue(fakeMember({ status: "LEFT" }));

    await leaveRoom("user-1", "room-1");

    expect(prismaMock.roomMember.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "member-1" },
        data: expect.objectContaining({ status: "LEFT" }),
      }),
    );
    expect(prismaMock.roomMember.delete).not.toHaveBeenCalled();
  });

  // ── promoção automática da lista de espera ──────────────────────────────────

  const confirmedLeaver = () =>
    fakeMember({ status: "CONFIRMED", role: "PLAYER", playRole: "LINE", room: { status: "OPEN" } });

  it("auto-promotes the head of the waitlist when a confirmed player leaves", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue(confirmedLeaver());
    prismaMock.room.findUnique.mockResolvedValue(FAKE_OPEN_ROOM); // autoPromote: true, 10 slots
    prismaMock.roomMember.count.mockResolvedValue(9); // 1 free slot after the leaver is gone
    prismaMock.roomMember.findMany
      .mockResolvedValueOnce([{ id: "waiting-1" }]) // waitlist head
      .mockResolvedValueOnce([]); // renumber pass

    await leaveRoom("user-1", "room-1");

    expect(prismaMock.roomMember.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "waiting-1" },
        data: expect.objectContaining({ status: "CONFIRMED", waitlistPosition: null }),
      }),
    );
    expect(prismaMock.memberAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ memberId: "waiting-1", action: "AUTO_PROMOTED" }),
    });
  });

  it("promotes only as many people as there are free slots", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue(confirmedLeaver());
    prismaMock.room.findUnique.mockResolvedValue(FAKE_OPEN_ROOM);
    prismaMock.roomMember.count.mockResolvedValue(9); // exactly 1 free
    prismaMock.roomMember.findMany.mockResolvedValue([]);

    await leaveRoom("user-1", "room-1");

    expect(prismaMock.roomMember.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 1, where: expect.objectContaining({ status: "WAITLIST" }) }),
    );
  });

  it("does NOT promote when the organizer turned autoPromote off", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue(confirmedLeaver());
    prismaMock.room.findUnique.mockResolvedValue({ ...FAKE_OPEN_ROOM, autoPromote: false });

    await leaveRoom("user-1", "room-1");

    expect(prismaMock.roomMember.findMany).not.toHaveBeenCalled();
    expect(prismaMock.memberAuditLog.create).not.toHaveBeenCalled();
  });

  it("does NOT promote once the room is no longer OPEN/LOCKED (substitution flow takes over)", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue(confirmedLeaver());
    prismaMock.room.findUnique.mockResolvedValue({ ...FAKE_OPEN_ROOM, status: "DRAWN" });

    await leaveRoom("user-1", "room-1");

    expect(prismaMock.roomMember.findMany).not.toHaveBeenCalled();
  });

  it("renumbers the waitlist when a waitlisted player leaves (no gaps)", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue(
      fakeMember({ status: "WAITLIST", role: "PLAYER", playRole: "LINE", room: { status: "OPEN" } }),
    );
    prismaMock.roomMember.findMany.mockResolvedValue([
      { id: "w-a", waitlistPosition: 1 },
      { id: "w-c", waitlistPosition: 3 }, // position 2 just left
    ]);

    await leaveRoom("user-1", "room-1");

    expect(prismaMock.roomMember.update).toHaveBeenCalledTimes(1);
    expect(prismaMock.roomMember.update).toHaveBeenCalledWith({
      where: { id: "w-c" },
      data: { waitlistPosition: 2 },
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Regra 4 — approveMember
// ══════════════════════════════════════════════════════════════════════════════

function makeTxMock(
  pendingMember: Partial<RoomMember>,
  countValue: number,
  roomSlots: { lineSlots: number; goalkeeperSlots: number; status?: string } = { lineSlots: 10, goalkeeperSlots: 2 },
) {
  return {
    $executeRaw: vi.fn().mockResolvedValue(1),
    room: { findUnique: vi.fn().mockResolvedValue({ status: "OPEN", ...roomSlots }) },
    roomMember: {
      findFirst: vi.fn().mockResolvedValue(fakeMember({ status: "PENDING", roomId: "room-1", ...pendingMember })),
      count: vi.fn().mockResolvedValue(countValue),
      aggregate: vi.fn().mockResolvedValue({ _max: { waitlistPosition: 0 } }),
      update: vi.fn().mockImplementation(
        ({ data }: { data: { status: string; waitlistPosition?: number } }) =>
          Promise.resolve(fakeMember({ status: data.status as "CONFIRMED" | "WAITLIST", waitlistPosition: data.waitlistPosition ?? null })),
      ),
    },
  };
}

describe("approveMember — Regra 4", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Test 7: membro não PENDING → INVALID_STATUS
  it("throws INVALID_STATUS (400) when member is not PENDING", async () => {
    prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<RoomMember>) => {
      const txMock = {
        $executeRaw: vi.fn().mockResolvedValue(1),
        room: { findUnique: vi.fn().mockResolvedValue(FAKE_OPEN_ROOM) },
        roomMember: {
          findFirst: vi.fn().mockResolvedValue(fakeMember({ status: "CONFIRMED", roomId: "room-1" })),
          count: vi.fn(),
          aggregate: vi.fn(),
          update: vi.fn(),
        },
      };
      return fn(txMock as unknown as typeof prismaMock);
    });

    await expect(approveMember("approver-1", "room-1", "member-1")).rejects.toMatchObject({
      code: "INVALID_STATUS",
      status: 400,
    });
  });

  // Aprovar em sala cancelada/finalizada/em andamento não pode confirmar ninguém
  it.each(["CANCELED", "FINISHED", "DRAWN", "LIVE"])(
    "throws ROOM_NOT_OPEN (400) when the room is %s",
    async (status) => {
      const tx = makeTxMock({ playRole: "LINE" }, 0, { lineSlots: 10, goalkeeperSlots: 2, status });
      prismaMock.$transaction.mockImplementation(async (fn: (t: typeof prismaMock) => Promise<RoomMember>) =>
        fn(tx as unknown as typeof prismaMock),
      );

      await expect(approveMember("approver-1", "room-1", "member-1")).rejects.toMatchObject({
        code: "ROOM_NOT_OPEN",
        status: 400,
      });
      expect(tx.roomMember.update).not.toHaveBeenCalled();
    },
  );

  // Dois aprovadores ao mesmo tempo: a trava da SALA (não só do membro) é que serializa
  it("locks the whole room row before counting vacancies", async () => {
    const tx = makeTxMock({ playRole: "LINE" }, 5);
    prismaMock.$transaction.mockImplementation(async (fn: (t: typeof prismaMock) => Promise<RoomMember>) =>
      fn(tx as unknown as typeof prismaMock),
    );

    await approveMember("approver-1", "room-1", "member-1");

    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    const sql = (tx.$executeRaw.mock.calls[0]![0] as TemplateStringsArray).join("?");
    expect(sql).toContain('"Room"');
    expect(sql).toContain("FOR UPDATE");
  });

  // Test 8: jogador de linha com vaga → CONFIRMED
  it("sets status to CONFIRMED when LINE player has a vacancy", async () => {
    prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<RoomMember>) =>
      fn(makeTxMock({ playRole: "LINE" }, 5) as unknown as typeof prismaMock), // 5 < 10 slots
    );

    const result = await approveMember("approver-1", "room-1", "member-1");
    expect(result.status).toBe("CONFIRMED");
  });

  // Test 9: jogador de linha sem vaga → WAITLIST
  it("sets status to WAITLIST when LINE player has no vacancy", async () => {
    prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<RoomMember>) =>
      fn(makeTxMock({ playRole: "LINE" }, 10) as unknown as typeof prismaMock), // 10 === 10 slots
    );

    const result = await approveMember("approver-1", "room-1", "member-1");
    expect(result.status).toBe("WAITLIST");
  });

  // Test 10: goleiro com vaga → CONFIRMED (cenário que estava falhando)
  it("sets status to CONFIRMED when GOALKEEPER has a vacancy (line full, keeper slots available)", async () => {
    prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<RoomMember>) =>
      // lineSlots: 10 full, goalkeeperSlots: 2, confirmados goleiros: 0 → 0 < 2 → CONFIRMED
      fn(makeTxMock({ playRole: "GOALKEEPER" }, 0, { lineSlots: 10, goalkeeperSlots: 2 }) as unknown as typeof prismaMock),
    );

    const result = await approveMember("approver-1", "room-1", "member-1");
    expect(result.status).toBe("CONFIRMED");
  });

  // Test 11: goleiro sem vaga de goleiro → WAITLIST
  it("sets status to WAITLIST when GOALKEEPER has no keeper vacancy", async () => {
    prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<RoomMember>) =>
      // goalkeeperSlots: 2, confirmados goleiros: 2 → 2 < 2 false → WAITLIST
      fn(makeTxMock({ playRole: "GOALKEEPER" }, 2, { lineSlots: 10, goalkeeperSlots: 2 }) as unknown as typeof prismaMock),
    );

    const result = await approveMember("approver-1", "room-1", "member-1");
    expect(result.status).toBe("WAITLIST");
  });

  // Test 12: CORRIDA — dois aprovadores, 1 vaga → segundo fica WAITLIST
  it("places second approver's member on WAITLIST when race condition occurs (1 vacancy)", async () => {
    let callCount = 0;

    prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<RoomMember>) => {
      callCount += 1;
      const isFirst = callCount === 1;
      return fn(makeTxMock({ playRole: "LINE" }, isFirst ? 9 : 10) as unknown as typeof prismaMock);
    });

    const first = await approveMember("approver-1", "room-1", "member-1");
    const second = await approveMember("approver-2", "room-1", "member-2");

    expect(first.status).toBe("CONFIRMED");
    expect(second.status).toBe("WAITLIST");
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Regra 5 — rejectMember
// ══════════════════════════════════════════════════════════════════════════════

describe("rejectMember — Regra 5", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Test 11: válido → REJECTED com decidedById
  it("sets status to REJECTED with decidedById when member is PENDING", async () => {
    const rejected = fakeMember({ status: "REJECTED", decidedById: "approver-1" });

    prismaMock.roomMember.findFirst.mockResolvedValue(fakeMember({ status: "PENDING" }));
    prismaMock.roomMember.update.mockResolvedValue(rejected);

    const result = await rejectMember("approver-1", "room-1", "member-1");

    expect(prismaMock.roomMember.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "member-1" },
        data: expect.objectContaining({
          status: "REJECTED",
          decidedById: "approver-1",
        }),
      }),
    );
    expect(result.status).toBe("REJECTED");
    expect(result.decidedById).toBe("approver-1");
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Regra 8 — promoteMember
// ══════════════════════════════════════════════════════════════════════════════

describe("promoteMember — Regra 8", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    passthroughTransaction();
  });

  // Test 12: sem vaga → NO_VACANCY
  it("throws NO_VACANCY (409) when there is no vacancy for the playRole", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue(
      fakeMember({
        status: "WAITLIST",
        playRole: "LINE",
        room: { status: "OPEN", lineSlots: 10, goalkeeperSlots: 2 },
      }),
    );
    prismaMock.roomMember.count.mockResolvedValue(10); // 10 === 10 slots → sem vaga

    await expect(promoteMember("approver-1", "room-1", "member-1")).rejects.toMatchObject({
      code: "NO_VACANCY",
      status: 409,
    });

    expect(prismaMock.roomMember.update).not.toHaveBeenCalled();
  });

  // Test 13: com vaga → CONFIRMED
  it("sets status to CONFIRMED and clears waitlistPosition when vacancy exists", async () => {
    const promoted = fakeMember({ status: "CONFIRMED", waitlistPosition: null });

    prismaMock.roomMember.findFirst.mockResolvedValue(
      fakeMember({
        status: "WAITLIST",
        playRole: "LINE",
        room: { status: "OPEN", lineSlots: 10, goalkeeperSlots: 2 },
      }),
    );
    prismaMock.roomMember.count.mockResolvedValue(7); // 7 < 10 → há vaga
    prismaMock.roomMember.update.mockResolvedValue(promoted);

    const result = await promoteMember("approver-1", "room-1", "member-1");

    expect(prismaMock.roomMember.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "member-1" },
        data: expect.objectContaining({
          status: "CONFIRMED",
          waitlistPosition: null,
        }),
      }),
    );
    expect(result.status).toBe("CONFIRMED");
    expect(result.waitlistPosition).toBeNull();
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Regra 10 — addCoOrganizer
// ══════════════════════════════════════════════════════════════════════════════

describe("addCoOrganizer — Regra 10", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const organizerMember = fakeMember({ userId: "organizer-1", role: "ORGANIZER", status: "CONFIRMED" });
  const coOrgMember = fakeMember({ id: "member-2", userId: "co-org-1", role: "CO_ORGANIZER", status: "CONFIRMED" });
  const confirmedPlayer = fakeMember({ id: "member-3", userId: "player-1", role: "PLAYER", status: "CONFIRMED" });

  // Test 14: CO_ORGANIZER tenta nomear → NOT_ORGANIZER (403)
  it("throws NOT_ORGANIZER (403) when requester is a CO_ORGANIZER", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValueOnce(
      fakeMember({ userId: "co-org-1", role: "CO_ORGANIZER", status: "CONFIRMED" }),
    );

    await expect(addCoOrganizer("co-org-1", "room-1", "player-1")).rejects.toMatchObject({
      code: "NOT_ORGANIZER",
      status: 403,
    });

    expect(prismaMock.roomMember.update).not.toHaveBeenCalled();
  });

  // Test 15: Alvo não é membro → NOT_MEMBER (404)
  it("throws NOT_MEMBER (404) when the target user is not a member of the room", async () => {
    prismaMock.roomMember.findFirst
      .mockResolvedValueOnce(organizerMember)   // requester lookup
      .mockResolvedValueOnce(null);             // target lookup

    await expect(addCoOrganizer("organizer-1", "room-1", "nonexistent-user")).rejects.toMatchObject({
      code: "NOT_MEMBER",
      status: 404,
    });

    expect(prismaMock.roomMember.update).not.toHaveBeenCalled();
  });

  // Test 16: Alvo não é CONFIRMED → NOT_CONFIRMED (400)
  it("throws NOT_CONFIRMED (400) when the target member is not CONFIRMED", async () => {
    prismaMock.roomMember.findFirst
      .mockResolvedValueOnce(organizerMember)
      .mockResolvedValueOnce(fakeMember({ id: "member-3", userId: "player-1", role: "PLAYER", status: "PENDING" }));

    await expect(addCoOrganizer("organizer-1", "room-1", "player-1")).rejects.toMatchObject({
      code: "NOT_CONFIRMED",
      status: 400,
    });

    expect(prismaMock.roomMember.update).not.toHaveBeenCalled();
  });

  // Test 17: Já existem 2 co-organizadores → CO_ORGANIZER_LIMIT (409)
  it("throws CO_ORGANIZER_LIMIT (409) when the room already has 2 co-organizers", async () => {
    prismaMock.roomMember.findFirst
      .mockResolvedValueOnce(organizerMember)
      .mockResolvedValueOnce(confirmedPlayer);
    prismaMock.roomMember.count.mockResolvedValue(2); // já tem 2 co-organizadores

    await expect(addCoOrganizer("organizer-1", "room-1", "player-1")).rejects.toMatchObject({
      code: "CO_ORGANIZER_LIMIT",
      status: 409,
    });

    expect(prismaMock.roomMember.update).not.toHaveBeenCalled();
  });

  // Test 18: Caso válido → atualiza role para CO_ORGANIZER
  it("updates role to CO_ORGANIZER when all conditions are met", async () => {
    const updated = fakeMember({ id: "member-3", userId: "player-1", role: "CO_ORGANIZER", status: "CONFIRMED" });

    prismaMock.roomMember.findFirst
      .mockResolvedValueOnce(organizerMember)
      .mockResolvedValueOnce(confirmedPlayer);
    prismaMock.roomMember.count.mockResolvedValue(1); // apenas 1 co-organizador existente
    prismaMock.roomMember.update.mockResolvedValue(updated);

    const result = await addCoOrganizer("organizer-1", "room-1", "player-1");

    expect(prismaMock.roomMember.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "member-3" },
        data: { role: "CO_ORGANIZER" },
      }),
    );
    expect(result.role).toBe("CO_ORGANIZER");
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Regra 10 — removeCoOrganizer
// ══════════════════════════════════════════════════════════════════════════════

describe("removeCoOrganizer — Regra 10", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const organizerMember = fakeMember({ userId: "organizer-1", role: "ORGANIZER", status: "CONFIRMED" });
  const coOrgMember = fakeMember({ id: "member-2", userId: "co-org-1", role: "CO_ORGANIZER", status: "CONFIRMED" });

  // Test 19: CO_ORGANIZER tenta remover → NOT_ORGANIZER (403)
  it("throws NOT_ORGANIZER (403) when requester is a CO_ORGANIZER", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValueOnce(
      fakeMember({ userId: "co-org-1", role: "CO_ORGANIZER", status: "CONFIRMED" }),
    );

    await expect(removeCoOrganizer("co-org-1", "room-1", "co-org-2")).rejects.toMatchObject({
      code: "NOT_ORGANIZER",
      status: 403,
    });

    expect(prismaMock.roomMember.update).not.toHaveBeenCalled();
  });

  // Test 20: Alvo não é CO_ORGANIZER → INVALID_STATUS (400)
  it("throws INVALID_STATUS (400) when the target member is not a CO_ORGANIZER", async () => {
    prismaMock.roomMember.findFirst
      .mockResolvedValueOnce(organizerMember)
      .mockResolvedValueOnce(fakeMember({ id: "member-3", userId: "player-1", role: "PLAYER", status: "CONFIRMED" }));

    await expect(removeCoOrganizer("organizer-1", "room-1", "player-1")).rejects.toMatchObject({
      code: "INVALID_STATUS",
      status: 400,
    });

    expect(prismaMock.roomMember.update).not.toHaveBeenCalled();
  });

  // Test 21: Caso válido → atualiza role para PLAYER
  it("updates role to PLAYER when target is a CO_ORGANIZER", async () => {
    const updated = fakeMember({ id: "member-2", userId: "co-org-1", role: "PLAYER", status: "CONFIRMED" });

    prismaMock.roomMember.findFirst
      .mockResolvedValueOnce(organizerMember)
      .mockResolvedValueOnce(coOrgMember);
    prismaMock.roomMember.update.mockResolvedValue(updated);

    const result = await removeCoOrganizer("organizer-1", "room-1", "co-org-1");

    expect(prismaMock.roomMember.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "member-2" },
        data: { role: "PLAYER" },
      }),
    );
    expect(result.role).toBe("PLAYER");
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Pedir de novo / trocar de função
// ══════════════════════════════════════════════════════════════════════════════

describe("joinRoom — asking again", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    passthroughTransaction();
    prismaMock.room.findUnique.mockResolvedValue(FAKE_OPEN_ROOM);
    prismaMock.roomMember.update.mockImplementation(({ data }: { data: object }) => Promise.resolve(data));
  });

  it.each(["LEFT", "REJECTED"] as const)(
    "someone who is %s can ask again: same row goes back to PENDING (role reset to PLAYER)",
    async (status) => {
      prismaMock.roomMember.findFirst.mockResolvedValue(
        fakeMember({ status, role: "CO_ORGANIZER", playRole: "LINE", decidedById: "org-1" }),
      );

      const result = await joinRoom("user-1", "room-1", { playRole: "GOALKEEPER" });

      expect(prismaMock.roomMember.create).not.toHaveBeenCalled();
      expect(prismaMock.roomMember.update).toHaveBeenCalledWith({
        where: { id: "member-1" },
        data: expect.objectContaining({
          status: "PENDING",
          role: "PLAYER",
          playRole: "GOALKEEPER",
          waitlistPosition: null,
          decidedById: null,
        }),
      });
      expect(result).toMatchObject({ status: "PENDING" });
    },
  );

  it("a returning member in a room without approval is placed by vacancy, not left PENDING", async () => {
    prismaMock.room.findUnique.mockResolvedValue({ ...FAKE_OPEN_ROOM, requireApproval: false });
    prismaMock.roomMember.findFirst.mockResolvedValue(fakeMember({ status: "LEFT" }));
    prismaMock.roomMember.count.mockResolvedValue(10); // full
    prismaMock.roomMember.aggregate.mockResolvedValue({ _max: { waitlistPosition: 0 } });

    const result = await joinRoom("user-1", "room-1", { playRole: "LINE" });

    expect(result).toMatchObject({ status: "WAITLIST", waitlistPosition: 1 });
  });

  it("a PENDING request can switch role by asking with the other role", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue(fakeMember({ status: "PENDING", playRole: "LINE" }));

    await joinRoom("user-1", "room-1", { playRole: "GOALKEEPER" });

    expect(prismaMock.roomMember.update).toHaveBeenCalledWith({
      where: { id: "member-1" },
      data: { playRole: "GOALKEEPER" },
    });
  });

  it.each([
    ["PENDING", "LINE"],
    ["CONFIRMED", "LINE"],
    ["CONFIRMED", "GOALKEEPER"],
    ["WAITLIST", "LINE"],
  ] as const)("still rejects %s asking as %s with ALREADY_MEMBER", async (status, asRole) => {
    prismaMock.roomMember.findFirst.mockResolvedValue(fakeMember({ status, playRole: "LINE" }));

    await expect(joinRoom("user-1", "room-1", { playRole: asRole })).rejects.toMatchObject({
      code: "ALREADY_MEMBER",
      status: 409,
    });
    expect(prismaMock.roomMember.update).not.toHaveBeenCalled();
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// removeMember — co-organizadores
// ══════════════════════════════════════════════════════════════════════════════

describe("removeMember — co-organizers", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    passthroughTransaction();
  });

  const coOrgTarget = () =>
    fakeMember({ id: "member-co2", userId: "co-2", role: "CO_ORGANIZER", status: "CONFIRMED", room: { status: "OPEN" } });

  it("a co-organizer cannot remove another co-organizer (403 NOT_ORGANIZER)", async () => {
    prismaMock.roomMember.findFirst
      .mockResolvedValueOnce(coOrgTarget()) // target
      .mockResolvedValueOnce({ role: "CO_ORGANIZER" }); // requester

    await expect(removeMember("co-1", "room-1", "member-co2")).rejects.toMatchObject({
      code: "NOT_ORGANIZER",
      status: 403,
    });
    expect(prismaMock.roomMember.update).not.toHaveBeenCalled();
    expect(prismaMock.roomMember.delete).not.toHaveBeenCalled();
  });

  it("the organizer can remove a co-organizer", async () => {
    prismaMock.roomMember.findFirst
      .mockResolvedValueOnce(coOrgTarget())
      .mockResolvedValueOnce({ role: "ORGANIZER" });
    prismaMock.room.findUnique.mockResolvedValue(undefined);

    await removeMember("org-1", "room-1", "member-co2");

    expect(prismaMock.roomMember.update).toHaveBeenCalledWith({
      where: { id: "member-co2" },
      data: { status: "LEFT" },
    });
  });

  it("a co-organizer can still remove a regular player", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValueOnce(
      fakeMember({ role: "PLAYER", status: "PENDING", room: { status: "OPEN" } }),
    );

    await removeMember("co-1", "room-1", "member-1");

    expect(prismaMock.roomMember.delete).toHaveBeenCalledTimes(1);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Regra do produto: jogadores só mudam FORA de partida ao vivo
// ══════════════════════════════════════════════════════════════════════════════

describe("no player changes during a live match", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    passthroughTransaction();
    prismaMock.match.findFirst.mockResolvedValue({ id: "match-live" }); // a match is running
  });

  it("markAbsent is refused (409 MATCH_IN_PROGRESS) and changes nothing", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue(
      fakeMember({ status: "CONFIRMED", role: "PLAYER", room: { status: "LIVE" } }),
    );

    await expect(markAbsent("org-1", "room-1", "member-1")).rejects.toMatchObject({
      code: "MATCH_IN_PROGRESS",
      status: 409,
    });
    expect(prismaMock.roomMember.update).not.toHaveBeenCalled();
  });

  it("removing a confirmed player is refused", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue(
      fakeMember({ status: "CONFIRMED", role: "PLAYER", room: { status: "LIVE" } }),
    );

    await expect(removeMember("org-1", "room-1", "member-1")).rejects.toMatchObject({ code: "MATCH_IN_PROGRESS" });
    expect(prismaMock.roomMember.update).not.toHaveBeenCalled();
  });

  it("substituting is refused", async () => {
    await expect(substitutePlayer("org-1", "room-1", "absent-1", "sub-1")).rejects.toMatchObject({
      code: "MATCH_IN_PROGRESS",
      status: 409,
    });
    expect(prismaMock.roomMember.update).not.toHaveBeenCalled();
  });

  it("between matches (no live match) the same actions are allowed", async () => {
    prismaMock.match.findFirst.mockResolvedValue(null);
    prismaMock.roomMember.findFirst.mockResolvedValue(
      fakeMember({ status: "CONFIRMED", role: "PLAYER", room: { status: "LIVE" } }),
    );
    prismaMock.roomMember.update.mockResolvedValue(fakeMember({ status: "NO_SHOW" }));

    await expect(markAbsent("org-1", "room-1", "member-1")).resolves.toBeDefined();
  });

  it("removing someone from a pending/waitlist is not blocked by a live match", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue(
      fakeMember({ status: "WAITLIST", role: "PLAYER", room: { status: "LIVE" } }),
    );
    prismaMock.roomMember.findMany.mockResolvedValue([]);

    await expect(removeMember("org-1", "room-1", "member-1")).resolves.toBeUndefined();
    expect(prismaMock.roomMember.delete).toHaveBeenCalledTimes(1);
  });

  it.each(["DRAWN", "LIVE", "FINISHED", "CANCELED"])("rejecting a request is refused when the room is %s", async (status) => {
    prismaMock.roomMember.findFirst.mockResolvedValue(fakeMember({ status: "PENDING", room: { status } }));

    await expect(rejectMember("org-1", "room-1", "member-1")).rejects.toMatchObject({ code: "ROOM_NOT_OPEN" });
    expect(prismaMock.roomMember.update).not.toHaveBeenCalled();
  });

  it.each(["FINISHED", "CANCELED"])("removing a player from a %s room is refused", async (status) => {
    prismaMock.match.findFirst.mockResolvedValue(null);
    prismaMock.roomMember.findFirst.mockResolvedValue(fakeMember({ status: "CONFIRMED", room: { status } }));

    await expect(removeMember("org-1", "room-1", "member-1")).rejects.toMatchObject({ code: "ROOM_CLOSED" });
  });
});
