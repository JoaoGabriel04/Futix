import type { ErrorRequestHandler, RequestHandler } from "express";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import { isTransactionConflict } from "../lib/retry.js";

type HttpError = Error & { status?: number; code?: string; type?: string };

function send(
  res: Parameters<ErrorRequestHandler>[2],
  status: number,
  code: string,
  message: string,
  details?: unknown,
): void {
  res.status(status).json({ error: { code, message, ...(details !== undefined && { details }) } });
}

/** Unknown route: JSON like every other error, instead of Express' HTML page (which also names the framework). */
export const notFoundHandler: RequestHandler = (req, res) => {
  send(res, 404, "NOT_FOUND", `Rota não encontrada: ${req.method} ${req.path}`);
};

export const errorHandler: ErrorRequestHandler = (err: HttpError, req, res, _next) => {
  if (err instanceof ZodError) {
    send(res, 400, "VALIDATION_ERROR", "Dados inválidos", err.flatten().fieldErrors);
    return;
  }

  // express.json() failures: the raw parser message ("Unexpected end of JSON input", ...)
  // must not reach the client, and the code should say what actually happened.
  if (err.type === "entity.parse.failed") {
    send(res, 400, "INVALID_JSON", "O corpo da requisição não é um JSON válido.");
    return;
  }
  if (err.type === "entity.too.large") {
    send(res, 413, "PAYLOAD_TOO_LARGE", "O corpo da requisição é grande demais.");
    return;
  }

  // Database conflicts that survive the services' own checks (two requests racing for the
  // same row). They are the client's to retry, not a server fault, and Prisma's internal
  // codes/messages must never be exposed.
  if (isTransactionConflict(err)) {
    send(res, 409, "CONFLICT_RETRY", "Muitas alterações ao mesmo tempo. Tente novamente.");
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      send(res, 409, "CONFLICT", "Esta ação entrou em conflito com outra feita ao mesmo tempo.");
      return;
    }
    if (err.code === "P2025") {
      send(res, 404, "NOT_FOUND", "Registro não encontrado.");
      return;
    }
  }

  const status = err.status ?? 500;
  const code = err.code ?? "INTERNAL_ERROR";

  if (status >= 500) {
    console.error(`[${req.method} ${req.path}] ${status} ${code}`, err);
  } else {
    console.warn(`[${req.method} ${req.path}] ${status} ${code} — ${err.message}`);
  }

  send(res, status, code, status < 500 ? err.message : "Ocorreu um erro interno. Tente novamente.");
};
