import type { RequestHandler } from "express";
import { prisma } from "../lib/prisma.js";

/**
 * "Excluir sala" only hides the room (Room.deletedAt): its matches and goals stay, because the
 * community statistics are computed from them. For everyone using the app the room no longer exists.
 * The same 404 covers a room an admin removed, or whose community an admin removed.
 */
export const hideDeletedRoom: RequestHandler = async (req, res, next) => {
  try {
    const room = await prisma.room.findUnique({
      where: { id: req.params["id"] ?? "" },
      select: { deletedAt: true, removedByAdminAt: true, community: { select: { removedByAdminAt: true } } },
    });
    if (room?.deletedAt || room?.removedByAdminAt || room?.community?.removedByAdminAt) {
      res.status(404).json({ error: { code: "ROOM_NOT_FOUND", message: "Sala não encontrada." } });
      return;
    }
    next();
  } catch (err) {
    next(err);
  }
};
