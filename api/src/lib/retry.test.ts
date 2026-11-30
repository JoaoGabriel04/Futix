import { describe, it, expect, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { withSerializationRetry } from "./retry.js";

const conflict = () =>
  new Prisma.PrismaClientKnownRequestError("write conflict", { code: "P2034", clientVersion: "5.22.0" });

describe("withSerializationRetry", () => {
  it("returns the result without retrying when nothing fails", async () => {
    const fn = vi.fn().mockResolvedValue("ok");
    await expect(withSerializationRetry(fn)).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("re-runs the operation after a serialization conflict (P2034) and returns its result", async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(conflict())
      .mockRejectedValueOnce(conflict())
      .mockResolvedValue("done");
    await expect(withSerializationRetry(fn)).resolves.toBe("done");
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("gives up after the attempt limit and rethrows the conflict", async () => {
    const fn = vi.fn().mockRejectedValue(conflict());
    await expect(withSerializationRetry(fn, 3)).rejects.toMatchObject({ code: "P2034" });
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("does not retry other errors", async () => {
    const boom = new Error("boom");
    const fn = vi.fn().mockRejectedValue(boom);
    await expect(withSerializationRetry(fn)).rejects.toBe(boom);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
