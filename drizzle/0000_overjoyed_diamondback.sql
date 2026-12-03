CREATE TABLE "ai_analyses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"asset_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"prompt_version" text DEFAULT 'v1' NOT NULL,
	"input_hash" text NOT NULL,
	"result" jsonb,
	"error" text,
	"confidence" double precision,
	"provider_metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_ai_analyses_confidence_range" CHECK ("ai_analyses"."confidence" is null or ("ai_analyses"."confidence" >= 0 and "ai_analyses"."confidence" <= 1)),
	CONSTRAINT "ck_ai_analyses_kind" CHECK ("ai_analyses"."kind" in ('understanding', 'subjects', 'crop', 'rotation', 'caption', 'ocr', 'grouping')),
	CONSTRAINT "ck_ai_analyses_status" CHECK ("ai_analyses"."status" in ('pending', 'running', 'succeeded', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "album_pages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"name" text,
	"template_id" uuid,
	"page_width_mm" double precision,
	"page_height_mm" double precision,
	"background" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"layout" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"schema_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_album_pages_position_non_negative" CHECK ("album_pages"."position" >= 0),
	CONSTRAINT "ck_album_pages_page_width_positive" CHECK ("album_pages"."page_width_mm" is null or "album_pages"."page_width_mm" > 0),
	CONSTRAINT "ck_album_pages_page_height_positive" CHECK ("album_pages"."page_height_mm" is null or "album_pages"."page_height_mm" > 0),
	CONSTRAINT "ck_album_pages_schema_version_positive" CHECK ("album_pages"."schema_version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "album_project_assets" (
	"project_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "album_project_assets_project_id_asset_id_pk" PRIMARY KEY("project_id","asset_id"),
	CONSTRAINT "ck_album_project_assets_sort_order_non_negative" CHECK ("album_project_assets"."sort_order" >= 0)
);
--> statement-breakpoint
CREATE TABLE "album_projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"orientation" text DEFAULT 'portrait' NOT NULL,
	"page_width_mm" double precision DEFAULT 210 NOT NULL,
	"page_height_mm" double precision DEFAULT 297 NOT NULL,
	"dpi" integer DEFAULT 300 NOT NULL,
	"bleed_mm" double precision DEFAULT 3 NOT NULL,
	"safe_margin_mm" double precision DEFAULT 5 NOT NULL,
	"background" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"schema_version" integer DEFAULT 1 NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_album_projects_page_width_positive" CHECK ("album_projects"."page_width_mm" > 0),
	CONSTRAINT "ck_album_projects_page_height_positive" CHECK ("album_projects"."page_height_mm" > 0),
	CONSTRAINT "ck_album_projects_dpi_positive" CHECK ("album_projects"."dpi" > 0),
	CONSTRAINT "ck_album_projects_bleed_non_negative" CHECK ("album_projects"."bleed_mm" >= 0),
	CONSTRAINT "ck_album_projects_safe_margin_non_negative" CHECK ("album_projects"."safe_margin_mm" >= 0),
	CONSTRAINT "ck_album_projects_schema_version_positive" CHECK ("album_projects"."schema_version" >= 1),
	CONSTRAINT "ck_album_projects_revision_positive" CHECK ("album_projects"."revision" >= 1),
	CONSTRAINT "ck_album_projects_status" CHECK ("album_projects"."status" in ('draft', 'active', 'ready', 'archived')),
	CONSTRAINT "ck_album_projects_orientation" CHECK ("album_projects"."orientation" in ('portrait', 'landscape', 'square'))
);
--> statement-breakpoint
CREATE TABLE "export_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"format" text DEFAULT 'pdf' NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"page_range" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"output_storage_key" text,
	"output_size_bytes" bigint,
	"progress" integer DEFAULT 0 NOT NULL,
	"error" text,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_export_jobs_progress_range" CHECK ("export_jobs"."progress" >= 0 and "export_jobs"."progress" <= 100),
	CONSTRAINT "ck_export_jobs_status" CHECK ("export_jobs"."status" in ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
	CONSTRAINT "ck_export_jobs_format" CHECK ("export_jobs"."format" in ('pdf', 'images'))
);
--> statement-breakpoint
CREATE TABLE "layout_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"category" text DEFAULT 'grid' NOT NULL,
	"orientation" text DEFAULT 'portrait' NOT NULL,
	"page_width_mm" double precision NOT NULL,
	"page_height_mm" double precision NOT NULL,
	"definition" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"is_builtin" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"schema_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "layout_templates_slug_unique" UNIQUE("slug"),
	CONSTRAINT "ck_layout_templates_page_width_positive" CHECK ("layout_templates"."page_width_mm" > 0),
	CONSTRAINT "ck_layout_templates_page_height_positive" CHECK ("layout_templates"."page_height_mm" > 0),
	CONSTRAINT "ck_layout_templates_version_positive" CHECK ("layout_templates"."version" >= 1),
	CONSTRAINT "ck_layout_templates_schema_version_positive" CHECK ("layout_templates"."schema_version" >= 1),
	CONSTRAINT "ck_layout_templates_category" CHECK ("layout_templates"."category" in ('grid', 'mixed', 'feature', 'freeform', 'blank', 'custom')),
	CONSTRAINT "ck_layout_templates_orientation" CHECK ("layout_templates"."orientation" in ('portrait', 'landscape', 'square'))
);
--> statement-breakpoint
CREATE TABLE "photo_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"storage_backend" text NOT NULL,
	"storage_key" text NOT NULL,
	"original_filename" text NOT NULL,
	"mime_type" text NOT NULL,
	"file_size_bytes" bigint NOT NULL,
	"width_px" integer,
	"height_px" integer,
	"checksum_sha256" text NOT NULL,
	"source_type" text DEFAULT 'upload' NOT NULL,
	"source_ref" jsonb,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "photo_assets_storage_key_unique" UNIQUE("storage_key"),
	CONSTRAINT "ck_photo_assets_file_size_non_negative" CHECK ("photo_assets"."file_size_bytes" >= 0),
	CONSTRAINT "ck_photo_assets_width_positive" CHECK ("photo_assets"."width_px" is null or "photo_assets"."width_px" > 0),
	CONSTRAINT "ck_photo_assets_height_positive" CHECK ("photo_assets"."height_px" is null or "photo_assets"."height_px" > 0),
	CONSTRAINT "ck_photo_assets_source_type" CHECK ("photo_assets"."source_type" in ('filesystem', 'upload', 's3', 'external'))
);
--> statement-breakpoint
CREATE TABLE "photo_frames" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"page_id" uuid NOT NULL,
	"asset_id" uuid,
	"transformation_id" uuid,
	"position" integer DEFAULT 0 NOT NULL,
	"x" double precision DEFAULT 0 NOT NULL,
	"y" double precision DEFAULT 0 NOT NULL,
	"width" double precision DEFAULT 1 NOT NULL,
	"height" double precision DEFAULT 1 NOT NULL,
	"photo_width_mm" double precision,
	"photo_height_mm" double precision,
	"padding_mm" double precision DEFAULT 0 NOT NULL,
	"border" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"background" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"z_index" integer DEFAULT 0 NOT NULL,
	"locked" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_photo_frames_origin_normalized" CHECK ("photo_frames"."x" >= 0 and "photo_frames"."y" >= 0 and "photo_frames"."x" <= 1 and "photo_frames"."y" <= 1),
	CONSTRAINT "ck_photo_frames_size_normalized" CHECK ("photo_frames"."width" > 0 and "photo_frames"."height" > 0 and "photo_frames"."width" <= 1 and "photo_frames"."height" <= 1),
	CONSTRAINT "ck_photo_frames_photo_width_positive" CHECK ("photo_frames"."photo_width_mm" is null or "photo_frames"."photo_width_mm" > 0),
	CONSTRAINT "ck_photo_frames_photo_height_positive" CHECK ("photo_frames"."photo_height_mm" is null or "photo_frames"."photo_height_mm" > 0),
	CONSTRAINT "ck_photo_frames_padding_non_negative" CHECK ("photo_frames"."padding_mm" >= 0),
	CONSTRAINT "ck_photo_frames_z_index_non_negative" CHECK ("photo_frames"."z_index" >= 0)
);
--> statement-breakpoint
CREATE TABLE "photo_metadata" (
	"asset_id" uuid PRIMARY KEY NOT NULL,
	"captured_at" timestamp with time zone,
	"camera_make" text,
	"camera_model" text,
	"lens" text,
	"orientation" integer,
	"gps_latitude" numeric(9, 6),
	"gps_longitude" numeric(9, 6),
	"raw_exif" jsonb,
	"extracted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_photo_metadata_orientation" CHECK ("photo_metadata"."orientation" is null or ("photo_metadata"."orientation" >= 1 and "photo_metadata"."orientation" <= 8))
);
--> statement-breakpoint
CREATE TABLE "photo_transformations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"asset_id" uuid NOT NULL,
	"crop_x" double precision DEFAULT 0 NOT NULL,
	"crop_y" double precision DEFAULT 0 NOT NULL,
	"crop_width" double precision DEFAULT 1 NOT NULL,
	"crop_height" double precision DEFAULT 1 NOT NULL,
	"rotation_degrees" double precision DEFAULT 0 NOT NULL,
	"flip_horizontal" boolean DEFAULT false NOT NULL,
	"flip_vertical" boolean DEFAULT false NOT NULL,
	"zoom" double precision DEFAULT 1 NOT NULL,
	"offset_x" double precision DEFAULT 0 NOT NULL,
	"offset_y" double precision DEFAULT 0 NOT NULL,
	"aspect_ratio" double precision,
	"border" jsonb,
	"is_ai_generated" boolean DEFAULT false NOT NULL,
	"ai_analysis_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_photo_transformations_crop_positive" CHECK ("photo_transformations"."crop_x" >= 0 and "photo_transformations"."crop_y" >= 0 and "photo_transformations"."crop_width" > 0 and "photo_transformations"."crop_height" > 0),
	CONSTRAINT "ck_photo_transformations_crop_within_image" CHECK ("photo_transformations"."crop_x" + "photo_transformations"."crop_width" <= 1.000001 and "photo_transformations"."crop_y" + "photo_transformations"."crop_height" <= 1.000001),
	CONSTRAINT "ck_photo_transformations_zoom_positive" CHECK ("photo_transformations"."zoom" > 0),
	CONSTRAINT "ck_photo_transformations_aspect_ratio_positive" CHECK ("photo_transformations"."aspect_ratio" is null or "photo_transformations"."aspect_ratio" > 0)
);
--> statement-breakpoint
CREATE TABLE "text_elements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"page_id" uuid,
	"frame_id" uuid,
	"kind" text DEFAULT 'caption' NOT NULL,
	"content" text DEFAULT '' NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"ai_analysis_id" uuid,
	"position_x" double precision,
	"position_y" double precision,
	"width" double precision,
	"height" double precision,
	"alignment" text DEFAULT 'center' NOT NULL,
	"typography" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_text_elements_exactly_one_parent" CHECK (("text_elements"."page_id" is not null and "text_elements"."frame_id" is null) or ("text_elements"."page_id" is null and "text_elements"."frame_id" is not null)),
	CONSTRAINT "ck_text_elements_position_x_normalized" CHECK ("text_elements"."position_x" is null or ("text_elements"."position_x" >= 0 and "text_elements"."position_x" <= 1)),
	CONSTRAINT "ck_text_elements_position_y_normalized" CHECK ("text_elements"."position_y" is null or ("text_elements"."position_y" >= 0 and "text_elements"."position_y" <= 1)),
	CONSTRAINT "ck_text_elements_kind" CHECK ("text_elements"."kind" in ('caption', 'date', 'description', 'title', 'free')),
	CONSTRAINT "ck_text_elements_source" CHECK ("text_elements"."source" in ('manual', 'exif', 'ai')),
	CONSTRAINT "ck_text_elements_alignment" CHECK ("text_elements"."alignment" in ('left', 'center', 'right'))
);
--> statement-breakpoint
ALTER TABLE "ai_analyses" ADD CONSTRAINT "ai_analyses_asset_id_photo_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."photo_assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "album_pages" ADD CONSTRAINT "album_pages_project_id_album_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."album_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "album_pages" ADD CONSTRAINT "album_pages_template_id_layout_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."layout_templates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "album_project_assets" ADD CONSTRAINT "album_project_assets_project_id_album_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."album_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "album_project_assets" ADD CONSTRAINT "album_project_assets_asset_id_photo_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."photo_assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "export_jobs" ADD CONSTRAINT "export_jobs_project_id_album_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."album_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photo_frames" ADD CONSTRAINT "photo_frames_page_id_album_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."album_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photo_frames" ADD CONSTRAINT "photo_frames_asset_id_photo_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."photo_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photo_frames" ADD CONSTRAINT "photo_frames_transformation_id_photo_transformations_id_fk" FOREIGN KEY ("transformation_id") REFERENCES "public"."photo_transformations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photo_metadata" ADD CONSTRAINT "photo_metadata_asset_id_photo_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."photo_assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photo_transformations" ADD CONSTRAINT "photo_transformations_asset_id_photo_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."photo_assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photo_transformations" ADD CONSTRAINT "photo_transformations_ai_analysis_id_ai_analyses_id_fk" FOREIGN KEY ("ai_analysis_id") REFERENCES "public"."ai_analyses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "text_elements" ADD CONSTRAINT "text_elements_page_id_album_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."album_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "text_elements" ADD CONSTRAINT "text_elements_frame_id_photo_frames_id_fk" FOREIGN KEY ("frame_id") REFERENCES "public"."photo_frames"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "text_elements" ADD CONSTRAINT "text_elements_ai_analysis_id_ai_analyses_id_fk" FOREIGN KEY ("ai_analysis_id") REFERENCES "public"."ai_analyses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ix_ai_analyses_asset_kind" ON "ai_analyses" USING btree ("asset_id","kind");--> statement-breakpoint
CREATE INDEX "ix_ai_analyses_status" ON "ai_analyses" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_ai_analyses_cache_key" ON "ai_analyses" USING btree ("asset_id","kind","input_hash","provider","model");--> statement-breakpoint
CREATE INDEX "ix_album_pages_project_id" ON "album_pages" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_album_pages_project_position" ON "album_pages" USING btree ("project_id","position");--> statement-breakpoint
CREATE INDEX "ix_export_jobs_project_status" ON "export_jobs" USING btree ("project_id","status");--> statement-breakpoint
CREATE INDEX "ix_photo_assets_imported_at" ON "photo_assets" USING btree ("imported_at");--> statement-breakpoint
CREATE INDEX "ix_photo_assets_checksum" ON "photo_assets" USING btree ("checksum_sha256");--> statement-breakpoint
CREATE INDEX "ix_photo_frames_page_position" ON "photo_frames" USING btree ("page_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_photo_frames_page_position" ON "photo_frames" USING btree ("page_id","position");--> statement-breakpoint
CREATE INDEX "ix_photo_transformations_asset_id" ON "photo_transformations" USING btree ("asset_id");--> statement-breakpoint
CREATE INDEX "ix_text_elements_page_id" ON "text_elements" USING btree ("page_id");--> statement-breakpoint
CREATE INDEX "ix_text_elements_frame_id" ON "text_elements" USING btree ("frame_id");