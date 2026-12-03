ALTER TABLE "photo_assets" ADD COLUMN "thumbnail_key" text;--> statement-breakpoint
ALTER TABLE "photo_assets" ADD COLUMN "preview_key" text;--> statement-breakpoint
CREATE INDEX "ix_photo_metadata_captured_at" ON "photo_metadata" USING btree ("captured_at");