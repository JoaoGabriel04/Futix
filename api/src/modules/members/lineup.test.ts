import { describe, it, expect, vi, beforeEach } from "vitest";

const { txMock } = vi.hoisted(() => ({
  txMock: {
    room: { findUnique: vi.fn() },
    draw: { findFirst: vi.fn() },
    drawTeam: { update: vi.fn(), create: vi.fn() },
  },
}));

import { addLinePlayerToRotation } from "./lineup.js";

const team = (id: string, n: number, queuePosition: number | null) => ({
  id, name: `Time ${id}`, queuePosition, playerIds: Array.from({ length: n }, (_, i) => `${id}-${i}`),
});
const draw = (teams: ReturnType<typeof team>[]) => txMock.draw.findFirst.mockResolvedValue({ id: "d1", teams });
const call = () => addLinePlayerToRotation(txMock as never, "r1", "newbie");

beforeEach(() => {
  vi.resetAllMocks();
  txMock.room.findUnique.mockResolvedValue({ teamSize: 4 });
});

describe("addLinePlayerToRotation (somebody joins the game after the draw)", () => {
  it("goes into the incomplete team that is the last barrier of the queue", async () => {
    draw([team("A", 4, null), team("B", 4, null), team("C", 4, 1), team("D", 2, 2)]);
    await expect(call()).resolves.toEqual({ teamId: "D", created: false });
    expect(txMock.drawTeam.update).toHaveBeenCalledWith({ where: { id: "D" }, data: { playerIds: ["D-0", "D-1", "newbie"] } });
    expect(txMock.drawTeam.create).not.toHaveBeenCalled();
  });

  it("with several incomplete teams in the queue, the one closest to the end is completed first", async () => {
    draw([team("A", 4, null), team("B", 4, null), team("C", 3, 1), team("D", 2, 2)]);
    await call();
    expect(txMock.drawTeam.update.mock.calls[0]![0].where.id).toBe("D");
  });

  it("never touches a team that is on the court", async () => {
    draw([team("A", 3, null), team("B", 4, null), team("C", 4, 1)]);
    txMock.drawTeam.create.mockResolvedValue({ id: "new" });
    await call();
    expect(txMock.drawTeam.update).not.toHaveBeenCalled();
    expect(txMock.drawTeam.create).toHaveBeenCalled();
  });

  it("when every team is complete, the newcomer starts a NEW incomplete team at the end of the queue", async () => {
    draw([team("A", 4, null), team("B", 4, null), team("C", 4, 1), team("D", 4, 2)]);
    txMock.drawTeam.create.mockResolvedValue({ id: "new" });
    await expect(call()).resolves.toEqual({ teamId: "new", created: true });
    expect(txMock.drawTeam.create.mock.calls[0]![0].data).toMatchObject({
      drawId: "d1", name: "Time 5", playerIds: ["newbie"], queuePosition: 3, consecutiveWins: 0,
    });
  });

  it("a queue with no teams yet (only the two on the court) puts the new team at position 1", async () => {
    draw([team("A", 4, null), team("B", 4, null)]);
    txMock.drawTeam.create.mockResolvedValue({ id: "new" });
    await call();
    expect(txMock.drawTeam.create.mock.calls[0]![0].data.queuePosition).toBe(1);
  });

  it("an old \"Sem time\" row (queuePosition -1) counts as the last team of the queue", async () => {
    draw([team("A", 4, null), team("B", 4, null), team("C", 4, 1), team("S", 2, -1)]);
    await call();
    expect(txMock.drawTeam.update.mock.calls[0]![0].where.id).toBe("S");
  });

  it("a room that has not been drawn has no teams to join: nothing happens", async () => {
    txMock.draw.findFirst.mockResolvedValue(null);
    await expect(call()).resolves.toBeNull();
  });
});
