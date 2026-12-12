ALTER TABLE "photo_frames" ADD COLUMN "fit" text DEFAULT 'cover' NOT NULL;

ALTER TABLE "photo_frames" ADD CONSTRAINT "ck_photo_frames_fit" CHECK ("fit" IN ('cover', 'contain'));
