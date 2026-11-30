export interface PageParams {
  page: number;
  pageSize: number;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

/** Reads ?page and ?pageSize from a query string, clamped to sane values (page >= 1, 1..100 per page). */
export function parsePage(query: Record<string, unknown>): PageParams {
  const num = (v: unknown): number => (typeof v === "string" ? Number.parseInt(v, 10) : Number.NaN);
  const page = num(query["page"]);
  const size = num(query["pageSize"]);
  return {
    page: Number.isFinite(page) && page >= 1 ? Math.min(page, 100_000) : 1,
    pageSize: Number.isFinite(size) && size >= 1 ? Math.min(size, MAX_PAGE_SIZE) : DEFAULT_PAGE_SIZE,
  };
}

export const skipOf = ({ page, pageSize }: PageParams): number => (page - 1) * pageSize;

/** First string value of a query param, trimmed and length-capped; undefined when empty. */
export function textParam(query: Record<string, unknown>, name: string, max = 80): string | undefined {
  const v = query[name];
  if (typeof v !== "string") return undefined;
  const t = v.trim().slice(0, max);
  return t || undefined;
}

/** "(11) 98765-4321" -> "(••) •••••-4321": the admin sees that a phone exists and its last digits, not the number. */
export function maskPhone(phone: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 4 ? `••••••${digits.slice(-4)}` : "••••";
}
