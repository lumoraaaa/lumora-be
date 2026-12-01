ALTER TABLE "StudioSettings" ADD COLUMN "branches" JSONB NOT NULL DEFAULT '[]'::jsonb;
