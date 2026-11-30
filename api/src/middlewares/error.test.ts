import { describe, it, expect, vi, beforeEach } from "vitest";
import { Prisma } from "@prisma/client";
import { ZodError, z } from "zod";
import { errorHandler, notFoundHandler } from "./error.js";

function run(err: unknown) {
  const json = vi.fn();
  const status = vi.fn().mockReturnThis();
  const res = { status, json } as unknown as Parameters<typeof errorHandler>[2];
  const req = { method: "POST", path: "/x" } as Parameters<typeof errorHandler>[1];
  errorHandler(err as Error, req, res, vi.fn());
  return { status: status.mock.calls[0]![0] as number, body: json.mock.calls[0]![0] };
}

const prismaError = (code: string) =>
  new Prisma.PrismaClientKnownRequestError("internal prisma text with table names", {
    code,
    clientVersion: "5.22.0",
  });

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("errorHandler", () => {
  it("malformed JSON: 400 INVALID_JSON without the parser's raw message", () => {
    const err = Object.assign(new SyntaxError("Unexpected end of JSON input"), {
      type: "entity.parse.failed",
      status: 400,
    });
    const { status, body } = run(err);
    expect(status).toBe(400);
    expect(body.error.code).toBe("INVALID_JSON");
    expect(JSON.stringify(body)).not.toContain("Unexpected end");
  });

  it("body too large: 413 PAYLOAD_TOO_LARGE", () => {
    const err = Object.assign(new Error("request entity too large"), {
      type: "entity.too.large",
      status: 413,
    });
    const { status, body } = run(err);
    expect(status).toBe(413);
    expect(body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it.each([
    ["P2034", 409, "CONFLICT_RETRY"],
    ["P2002", 409, "CONFLICT"],
    ["P2025", 404, "NOT_FOUND"],
  ])("Prisma %s becomes %i %s and never leaks Prisma's text", (code, expectedStatus, expectedCode) => {
    const { status, body } = run(prismaError(code));
    expect(status).toBe(expectedStatus);
    expect(body.error.code).toBe(expectedCode);
    expect(JSON.stringify(body)).not.toMatch(/prisma|table/i);
  });

  it("unknown Prisma errors stay a generic 500", () => {
    const { status, body } = run(prismaError("P9999"));
    expect(status).toBe(500);
    expect(body.error.message).toBe("Ocorreu um erro interno. Tente novamente.");
  });

  it("service errors keep their status, code and message", () => {
    const { status, body } = run(
      Object.assign(new Error("Sala não encontrada."), { status: 404, code: "ROOM_NOT_FOUND" }),
    );
    expect(status).toBe(404);
    expect(body).toEqual({ error: { code: "ROOM_NOT_FOUND", message: "Sala não encontrada." } });
  });

  it("internal errors never expose their message", () => {
    const { status, body } = run(new Error("connection to 10.0.0.5 refused"));
    expect(status).toBe(500);
    expect(JSON.stringify(body)).not.toContain("10.0.0.5");
  });

  it("zod errors: 400 VALIDATION_ERROR with field details", () => {
    const result = z.object({ a: z.string() }).safeParse({});
    const { status, body } = run((result as { error: ZodError }).error);
    expect(status).toBe(400);
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.details).toHaveProperty("a");
  });
});

describe("notFoundHandler", () => {
  it("answers unknown routes with JSON instead of Express' HTML page", () => {
    const json = vi.fn();
    const status = vi.fn().mockReturnThis();
    const res = { status, json } as unknown as Parameters<typeof notFoundHandler>[1];
    notFoundHandler({ method: "GET", path: "/nada" } as Parameters<typeof notFoundHandler>[0], res, vi.fn());
    expect(status).toHaveBeenCalledWith(404);
    expect(json.mock.calls[0]![0].error.code).toBe("NOT_FOUND");
  });
});
