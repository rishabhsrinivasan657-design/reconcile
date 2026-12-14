-- M8 (ADR-0017): an ordered item can have several delivery and invoice lines.
-- Add the lists, copy the existing single lines into them, then drop the old columns.
ALTER TABLE "LineMatch"
  ADD COLUMN "rrLineKeys" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "invLineKeys" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

UPDATE "LineMatch" SET
  "rrLineKeys" = CASE WHEN "rrLineKey" IS NULL THEN ARRAY[]::TEXT[] ELSE ARRAY["rrLineKey"] END,
  "invLineKeys" = CASE WHEN "invLineKey" IS NULL THEN ARRAY[]::TEXT[] ELSE ARRAY["invLineKey"] END;

ALTER TABLE "LineMatch" DROP COLUMN "rrLineKey", DROP COLUMN "invLineKey";
