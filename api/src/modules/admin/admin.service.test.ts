import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock } = vi.hoisted(() => {
  const prismaMock = {
    community: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn(), count: vi.fn() },
    adminAuditLog: { create: vi.fn(), findMany: vi.fn(), count: vi.fn() },
    user: { findMany: vi.fn() },
    $transaction: vi.fn(),
  };
  prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) => fn(prismaMock));
  return { prismaMock };
});
vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));

import { listAdminCommunities, setCommunityVerified, listAuditLog } from "./admin.service.js";

beforeEach(() => {
  vi.resetAllMocks();
  prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) => fn(prismaMock));
  prismaMock.user.findMany.mockResolvedValue([]);
});

describe("setCommunityVerified", () => {
  it("verifies: sets verified and verifiedAt, and writes an audit row naming admin and community", async () => {
    prismaMock.community.findUnique.mockResolvedValue({ id: "c1", name: "Fut da Igreja", verified: false });
    await setCommunityVerified("adm", "c1", true);
    expect(prismaMock.community.update.mock.calls[0]![0]).toMatchObject({
      where: { id: "c1" },
      data: { verified: true },
    });
    expect(prismaMock.community.update.mock.calls[0]![0].data.verifiedAt).toBeInstanceOf(Date);
    expect(prismaMock.adminAuditLog.create.mock.calls[0]![0].data).toMatchObject({
      adminId: "adm", action: "VERIFY_COMMUNITY", targetType: "COMMUNITY", targetId: "c1", targetLabel: "Fut da Igreja",
    });
  });

  it("removes the seal: verified false, verifiedAt null, audit UNVERIFY_COMMUNITY", async () => {
    prismaMock.community.findUnique.mockResolvedValue({ id: "c1", name: "X", verified: true });
    await setCommunityVerified("adm", "c1", false);
    expect(prismaMock.community.update.mock.calls[0]![0].data).toEqual({ verified: false, verifiedAt: null });
    expect(prismaMock.adminAuditLog.create.mock.calls[0]![0].data.action).toBe("UNVERIFY_COMMUNITY");
  });

  it("repeating the same action changes nothing and logs nothing", async () => {
    prismaMock.community.findUnique.mockResolvedValue({ id: "c1", name: "X", verified: true });
    await setCommunityVerified("adm", "c1", true);
    expect(prismaMock.community.update).not.toHaveBeenCalled();
    expect(prismaMock.adminAuditLog.create).not.toHaveBeenCalled();
  });

  it("404 for a community that does not exist", async () => {
    prismaMock.community.findUnique.mockResolvedValue(null);
    await expect(setCommunityVerified("adm", "nope", true)).rejects.toMatchObject({ status: 404, code: "COMMUNITY_NOT_FOUND" });
  });
});

describe("listAdminCommunities", () => {
  it("searches name or slug, case-insensitive, and is capped", async () => {
    prismaMock.community.findMany.mockResolvedValue([]);
    prismaMock.community.count.mockResolvedValue(0);
    await listAdminCommunities({ q: "  Igreja ", page: 1, pageSize: 50 });
    const arg = prismaMock.community.findMany.mock.calls[0]![0];
    expect(arg.where.OR).toEqual([
      { name: { contains: "Igreja", mode: "insensitive" } },
      { slug: { contains: "Igreja", mode: "insensitive" } },
    ]);
    expect(arg.take).toBe(50);
  });

  it("no search term means no filter", async () => {
    prismaMock.community.findMany.mockResolvedValue([]);
    prismaMock.community.count.mockResolvedValue(0);
    await listAdminCommunities({ page: 1, pageSize: 50 });
    expect(prismaMock.community.findMany.mock.calls[0]![0].where).toEqual({});
  });
});

describe("listAuditLog", () => {
  it("returns the latest 50 actions, newest first, with the admin's name", async () => {
    prismaMock.adminAuditLog.findMany.mockResolvedValue([
      { id: "a1", adminId: "adm", action: "VERIFY_COMMUNITY", targetType: "COMMUNITY", targetId: "c1", targetLabel: "X", metadata: null, createdAt: new Date() },
    ]);
    prismaMock.user.findMany.mockResolvedValue([{ id: "adm", name: "Admin" }]);
    prismaMock.adminAuditLog.count.mockResolvedValue(1);
    const page = await listAuditLog({ page: 1, pageSize: 50 });
    expect(prismaMock.adminAuditLog.findMany.mock.calls[0]![0]).toMatchObject({ orderBy: { createdAt: "desc" }, take: 50, skip: 0 });
    expect(page.total).toBe(1);
    expect(page.items[0]).toMatchObject({ adminName: "Admin", action: "VERIFY_COMMUNITY", targetType: "COMMUNITY", targetLabel: "X" });
  });
});
