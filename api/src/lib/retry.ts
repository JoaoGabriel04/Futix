import { Prisma } from "@prisma/client";

/**
 * True when the database refused a transaction only because a concurrent one got in its way:
 * Prisma's P2034 (write conflict / deadlock) or the same condition surfaced as an "unknown"
 * request error carrying PostgreSQL's wording (serialization failure 40001, deadlock 40P01).
 */
export function isTransactionConflict(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError) return err.code === "P2034";
  if (err instanceof Prisma.PrismaClientUnknownRequestError) {
    return /could not serialize|serialization failure|deadlock detected|40001|40P01/i.test(err.message);
  }
  return false;
}

/**
 * Re-runs an operation that failed only because a concurrent SERIALIZABLE transaction got in
 * its way. The database asks for exactly this: the work is correct, it just has to be done
 * again once the other transaction has committed. Anything else (including running out of
 * attempts) is rethrown untouched.
 */
export async function withSerializationRetry<T>(fn: () => Promise<T>, attempts = 8): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (!isTransactionConflict(err) || attempt >= attempts) throw err;
      // jittered, growing back-off so the competing transactions do not collide again in lockstep
      await new Promise((resolve) => setTimeout(resolve, 20 * attempt + Math.random() * 40 * attempt));
    }
  }
}
