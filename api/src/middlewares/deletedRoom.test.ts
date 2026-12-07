import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response } from "express";

const { prismaMock } = vi.hoisted(() => ({ prismaMock: { room: { findUnique: vi.fn() } } }));
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

import { hideDeletedRoom } from "./deletedRoom.js";

const run = async () => {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  const next = vi.fn();
  await hideDeletedRoom({ params: { id: "r1" } } as unknown as Request, res as unknown as Response, next);
  return { res, next };
};

beforeEach(() => vi.resetAllMocks());

describe("hideDeletedRoom", () => {
  it("answers 404 for a deleted room", async () => {
    prismaMock.room.findUnique.mockResolvedValue({ deletedAt: new Date() });
    const { res, next } = await run();
    expect(res.status).toHaveBeenCalledWith(404);
    expect(next).not.toHaveBeenCalled();
  });

  it.each([{ deletedAt: null }, null])("lets the request through otherwise (%j)", async (room) => {
    prismaMock.room.findUnique.mockResolvedValue(room);
    const { next } = await run();
    expect(next).toHaveBeenCalledWith();
  });
});
