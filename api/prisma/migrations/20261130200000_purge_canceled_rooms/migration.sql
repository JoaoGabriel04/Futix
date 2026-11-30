-- Cancelling a room now deletes it. Remove the rooms that were only marked CANCELED before this change
-- (members, invites, draws and matches go with them through ON DELETE CASCADE).
DELETE FROM "Room" WHERE "status" = 'CANCELED';
