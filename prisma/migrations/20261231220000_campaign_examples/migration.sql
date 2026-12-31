-- The SMS that made a campaign wait are found once, at its start, and not again on every look

ALTER TABLE "campaigns" ADD COLUMN "examples" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
