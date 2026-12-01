-- Players left over by a draw used to sit in a pseudo-team "Sem time" (queuePosition -1) outside the rotation.
-- They are now a real, incomplete team at the end of the queue, which the rotation completes. Convert the
-- draws that already exist: the old row becomes "Time N" in the last queue position.
UPDATE "DrawTeam" AS t
SET "queuePosition" = s."maxpos" + 1,
    "name" = 'Time ' || (s."cnt" + 1)
FROM (
  SELECT "drawId",
         COALESCE(MAX("queuePosition") FILTER (WHERE "queuePosition" > 0), 0) AS "maxpos",
         COUNT(*) FILTER (WHERE "queuePosition" IS DISTINCT FROM -1) AS "cnt"
  FROM "DrawTeam"
  GROUP BY "drawId"
) AS s
WHERE t."drawId" = s."drawId" AND t."queuePosition" = -1;
