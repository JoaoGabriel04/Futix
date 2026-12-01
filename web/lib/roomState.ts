/**
 * Two different things, two different words — never mix them:
 *
 *  - ROOM  "em andamento"  (RoomStatus.LIVE): the organizer started the room. Teams are drawn and the
 *    matches are being played one after another. It stays like this BETWEEN matches too, with nothing
 *    happening on the court.
 *  - MATCH "ao vivo"       (MatchStatus.LIVE): a match is actually being played right now, with the
 *    clock running. A paused match is "pausada", not "ao vivo".
 *
 * Use these helpers instead of comparing `status === "LIVE"` on the spot, so the question being asked
 * (is the room started? is a match running?) is always explicit.
 */

/** The room was started (matches happen in it), whether or not a match is running at this moment. */
export function isRoomInProgress(roomStatus: string | undefined | null): boolean {
  return roomStatus === "LIVE";
}

/** A match is being played right now (clock running). Paused and finished matches are not. */
export function isMatchRunning(match: { status: string } | null | undefined): boolean {
  return match?.status === "LIVE";
}
