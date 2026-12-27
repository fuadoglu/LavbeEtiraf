CREATE TABLE "lv_adsense_regions" (
  "month" TEXT NOT NULL,
  "locale" TEXT NOT NULL,
  "region" TEXT NOT NULL,
  "impressions" TEXT NOT NULL CHECK(typeof("impressions") IN ('text','null')) CHECK(substr("impressions",1,1)<>'-'),
  "usd_micros" TEXT NOT NULL CHECK(typeof("usd_micros") IN ('text','null')),
  "fetched_at" TEXT NOT NULL,
  PRIMARY KEY("month","locale","region")
);
CREATE TABLE "lv_ai_production_days" (
  "day" TEXT NOT NULL,
  "locale" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "target" INTEGER NOT NULL CHECK(substr("target",1,1)<>'-'),
  PRIMARY KEY("day","locale","category","kind")
);
CREATE TABLE "lv_ai_production_rules" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "locale" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "minimum" INTEGER NOT NULL CHECK(substr("minimum",1,1)<>'-'),
  "maximum" INTEGER NOT NULL CHECK(substr("maximum",1,1)<>'-'),
  "ceiling" INTEGER NOT NULL CHECK(substr("ceiling",1,1)<>'-'),
  "created_at" TEXT,
  "updated_at" TEXT,
  PRIMARY KEY("id")
);
CREATE TABLE "lv_ai_production_tasks" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "batch_id" TEXT NOT NULL,
  "day" TEXT NOT NULL,
  "locale" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "slot" INTEGER NOT NULL CHECK(substr("slot",1,1)<>'-'),
  "status" TEXT NOT NULL,
  "parent_id" TEXT CHECK(typeof("parent_id") IN ('text','null')) CHECK(substr("parent_id",1,1)<>'-'),
  "parent_version" TEXT CHECK(typeof("parent_version") IN ('text','null')) CHECK(substr("parent_version",1,1)<>'-'),
  "published_id" TEXT CHECK(typeof("published_id") IN ('text','null')) CHECK(substr("published_id",1,1)<>'-'),
  "published_at" TEXT,
  "lease_until" TEXT,
  "ciphertext" TEXT,
  "fingerprint" TEXT,
  "similarity" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "title_hash" TEXT,
  "premise_hash" TEXT,
  "opening_hash" TEXT,
  "ending_hash" TEXT,
  "brief" TEXT,
  "premise_signatures" TEXT,
  "editor_assessment" TEXT,
  "editor_scope" TEXT,
  PRIMARY KEY("id"),
  CHECK("brief" IS NULL OR json_valid("brief")),
  CHECK("premise_signatures" IS NULL OR json_valid("premise_signatures"))
);
CREATE TABLE "lv_ai_reviews" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "scope" TEXT NOT NULL,
  "model" TEXT NOT NULL,
  "policy" TEXT NOT NULL,
  "locale" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "confession_id" TEXT NOT NULL CHECK(typeof("confession_id") IN ('text','null')) CHECK(substr("confession_id",1,1)<>'-'),
  "target_id" TEXT NOT NULL CHECK(typeof("target_id") IN ('text','null')) CHECK(substr("target_id",1,1)<>'-'),
  "revision_id" TEXT NOT NULL CHECK(typeof("revision_id") IN ('text','null')) CHECK(substr("revision_id",1,1)<>'-'),
  "parent_version" INTEGER NOT NULL CHECK(substr("parent_version",1,1)<>'-'),
  "target_version" INTEGER NOT NULL CHECK(substr("target_version",1,1)<>'-'),
  "state" TEXT NOT NULL,
  "verdict" TEXT,
  "reason" TEXT,
  "duration_ms" INTEGER CHECK(substr("duration_ms",1,1)<>'-'),
  "human_decision" TEXT,
  "wait_seconds" INTEGER CHECK(substr("wait_seconds",1,1)<>'-'),
  "sample" INTEGER NOT NULL,
  "hidden_at" TEXT,
  "restored_at" TEXT,
  "created_at" TEXT NOT NULL,
  PRIMARY KEY("id")
);
CREATE TABLE "lv_ai_review_pilots" (
  "scope" TEXT NOT NULL,
  "stopped_at" TEXT,
  PRIMARY KEY("scope")
);
CREATE TABLE "lv_automation_controls" (
  "id" INTEGER NOT NULL CHECK(substr("id",1,1)<>'-'),
  "version" INTEGER NOT NULL CHECK(substr("version",1,1)<>'-'),
  "generate" INTEGER NOT NULL,
  "review" INTEGER NOT NULL,
  "publish" INTEGER NOT NULL,
  "approve" INTEGER NOT NULL,
  "languages" TEXT NOT NULL,
  "pilot" TEXT NOT NULL,
  "generation_budget" INTEGER NOT NULL CHECK(substr("generation_budget",1,1)<>'-'),
  "review_budget" INTEGER NOT NULL CHECK(substr("review_budget",1,1)<>'-'),
  "created_at" TEXT,
  "updated_at" TEXT,
  "monthly_budget" INTEGER CHECK(substr("monthly_budget",1,1)<>'-'),
  "model_profile" TEXT,
  "story_model" TEXT,
  "story_rotation" INTEGER NOT NULL,
  PRIMARY KEY("id"),
  CHECK("languages" IS NULL OR json_valid("languages")),
  CHECK("pilot" IS NULL OR json_valid("pilot"))
);
CREATE TABLE "lv_automation_usage" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "day" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "locale" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "model" TEXT NOT NULL,
  "reserved_cents" INTEGER NOT NULL CHECK(substr("reserved_cents",1,1)<>'-'),
  "status" TEXT NOT NULL,
  "created_at" TEXT NOT NULL,
  "input_tokens" INTEGER CHECK(substr("input_tokens",1,1)<>'-'),
  "output_tokens" INTEGER CHECK(substr("output_tokens",1,1)<>'-'),
  "failure_code" TEXT,
  "production_task_id" TEXT CHECK(typeof("production_task_id") IN ('text','null')) CHECK(substr("production_task_id",1,1)<>'-'),
  "estimated_microcents" TEXT CHECK(typeof("estimated_microcents") IN ('text','null')) CHECK(substr("estimated_microcents",1,1)<>'-'),
  "elapsed_ms" INTEGER CHECK(substr("elapsed_ms",1,1)<>'-'),
  "quality_flagged" INTEGER,
  PRIMARY KEY("id")
);
CREATE TABLE "lv_bulk_import_rows" (
  "revision_id" TEXT NOT NULL CHECK(typeof("revision_id") IN ('text','null')) CHECK(substr("revision_id",1,1)<>'-'),
  "fingerprint" TEXT NOT NULL,
  "original" INTEGER,
  PRIMARY KEY("revision_id"),
  FOREIGN KEY("revision_id") REFERENCES "lv_confession_revisions"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_cache" (
  "key" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  "expiration" TEXT NOT NULL CHECK(typeof("expiration") IN ('text','null')),
  PRIMARY KEY("key")
);
CREATE TABLE "lv_cache_locks" (
  "key" TEXT NOT NULL,
  "owner" TEXT NOT NULL,
  "expiration" TEXT NOT NULL CHECK(typeof("expiration") IN ('text','null')),
  PRIMARY KEY("key")
);
CREATE TABLE "lv_comment_ownerships" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "comment_id" TEXT NOT NULL CHECK(typeof("comment_id") IN ('text','null')) CHECK(substr("comment_id",1,1)<>'-'),
  "user_id" TEXT CHECK(typeof("user_id") IN ('text','null')) CHECK(substr("user_id",1,1)<>'-'),
  "session_token_hash" TEXT,
  "owner_token_hash" TEXT,
  "recovery_token_hash" TEXT NOT NULL,
  "credential_version" INTEGER NOT NULL CHECK(substr("credential_version",1,1)<>'-'),
  "created_at" TEXT,
  "updated_at" TEXT,
  "device_token_hash" TEXT,
  PRIMARY KEY("id"),
  FOREIGN KEY("comment_id") REFERENCES "lv_confession_comments"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY("user_id") REFERENCES "lv_users"("id") ON UPDATE RESTRICT ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_comment_responses" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "comment_id" TEXT NOT NULL CHECK(typeof("comment_id") IN ('text','null')) CHECK(substr("comment_id",1,1)<>'-'),
  "status" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "public_revision_id" TEXT CHECK(typeof("public_revision_id") IN ('text','null')) CHECK(substr("public_revision_id",1,1)<>'-'),
  "lock_version" INTEGER NOT NULL CHECK(substr("lock_version",1,1)<>'-'),
  "visibility_version" TEXT NOT NULL CHECK(typeof("visibility_version") IN ('text','null')) CHECK(substr("visibility_version",1,1)<>'-'),
  "published_at" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  PRIMARY KEY("id"),
  FOREIGN KEY("comment_id") REFERENCES "lv_confession_comments"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY("public_revision_id") REFERENCES "lv_comment_response_revisions"("id") ON UPDATE RESTRICT ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_comment_response_revisions" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "response_id" TEXT NOT NULL CHECK(typeof("response_id") IN ('text','null')) CHECK(substr("response_id",1,1)<>'-'),
  "revision" INTEGER NOT NULL CHECK(substr("revision",1,1)<>'-'),
  "body" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "reviewed_by_user_id" TEXT CHECK(typeof("reviewed_by_user_id") IN ('text','null')) CHECK(substr("reviewed_by_user_id",1,1)<>'-'),
  "reviewed_at" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  PRIMARY KEY("id"),
  FOREIGN KEY("response_id") REFERENCES "lv_comment_responses"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY("reviewed_by_user_id") REFERENCES "lv_users"("id") ON UPDATE RESTRICT ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_confessions" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "locale" TEXT NOT NULL,
  "category_key" TEXT,
  "status" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "excerpt" TEXT,
  "published_at" TEXT,
  "public_updated_at" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "public_id" TEXT,
  "author_alias" TEXT,
  "response_expectation" TEXT,
  "age_confirmed_at" TEXT,
  "submission_key_hash" TEXT,
  "payload_fingerprint" TEXT,
  "lock_version" INTEGER NOT NULL CHECK(substr("lock_version",1,1)<>'-'),
  "visibility_version" TEXT NOT NULL CHECK(typeof("visibility_version") IN ('text','null')) CHECK(substr("visibility_version",1,1)<>'-'),
  "ever_public" INTEGER NOT NULL,
  "deleted_at" TEXT,
  "republish_requested_at" TEXT,
  "public_revision_id" TEXT CHECK(typeof("public_revision_id") IN ('text','null')) CHECK(substr("public_revision_id",1,1)<>'-'),
  "reviews_open" INTEGER NOT NULL,
  "support_count" INTEGER NOT NULL CHECK(substr("support_count",1,1)<>'-'),
  "unique_read_count" TEXT NOT NULL CHECK(typeof("unique_read_count") IN ('text','null')) CHECK(substr("unique_read_count",1,1)<>'-'),
  "ad_review_visibility_version" TEXT CHECK(typeof("ad_review_visibility_version") IN ('text','null')) CHECK(substr("ad_review_visibility_version",1,1)<>'-'),
  "staff_assignee_id" TEXT CHECK(typeof("staff_assignee_id") IN ('text','null')) CHECK(substr("staff_assignee_id",1,1)<>'-'),
  "participation_pruned_at" TEXT,
  "is_editorial_example" INTEGER NOT NULL,
  "public_before_hide" INTEGER NOT NULL,
  "ad_rejection_visibility_version" TEXT CHECK(typeof("ad_rejection_visibility_version") IN ('text','null')) CHECK(substr("ad_rejection_visibility_version",1,1)<>'-'),
  "origin" TEXT NOT NULL,
  "first_published_at" TEXT,
  PRIMARY KEY("id"),
  FOREIGN KEY("public_revision_id") REFERENCES "lv_confession_revisions"("id") ON UPDATE RESTRICT ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY("staff_assignee_id") REFERENCES "lv_users"("id") ON UPDATE RESTRICT ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_confession_comments" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "confession_id" TEXT NOT NULL CHECK(typeof("confession_id") IN ('text','null')) CHECK(substr("confession_id",1,1)<>'-'),
  "parent_comment_id" TEXT CHECK(typeof("parent_comment_id") IN ('text','null')) CHECK(substr("parent_comment_id",1,1)<>'-'),
  "public_id" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "author_alias" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "public_revision_id" TEXT CHECK(typeof("public_revision_id") IN ('text','null')) CHECK(substr("public_revision_id",1,1)<>'-'),
  "lock_version" INTEGER NOT NULL CHECK(substr("lock_version",1,1)<>'-'),
  "visibility_version" TEXT NOT NULL CHECK(typeof("visibility_version") IN ('text','null')) CHECK(substr("visibility_version",1,1)<>'-'),
  "reaction_count" INTEGER NOT NULL CHECK(substr("reaction_count",1,1)<>'-'),
  "idempotency_hash" TEXT,
  "idempotency_fingerprint" TEXT,
  "published_at" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "origin" TEXT NOT NULL,
  "first_published_at" TEXT,
  PRIMARY KEY("id"),
  FOREIGN KEY("confession_id") REFERENCES "lv_confessions"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY("parent_comment_id") REFERENCES "lv_confession_comments"("id") ON UPDATE RESTRICT ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY("public_revision_id") REFERENCES "lv_confession_comment_revisions"("id") ON UPDATE RESTRICT ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_confession_comment_reactions" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "comment_id" TEXT NOT NULL CHECK(typeof("comment_id") IN ('text','null')) CHECK(substr("comment_id",1,1)<>'-'),
  "participant_hash" TEXT NOT NULL,
  "is_active" INTEGER NOT NULL,
  "created_at" TEXT,
  "updated_at" TEXT,
  PRIMARY KEY("id"),
  FOREIGN KEY("comment_id") REFERENCES "lv_confession_comments"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_confession_comment_revisions" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "comment_id" TEXT NOT NULL CHECK(typeof("comment_id") IN ('text','null')) CHECK(substr("comment_id",1,1)<>'-'),
  "revision" INTEGER NOT NULL CHECK(substr("revision",1,1)<>'-'),
  "body" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "reviewed_by_user_id" TEXT CHECK(typeof("reviewed_by_user_id") IN ('text','null')) CHECK(substr("reviewed_by_user_id",1,1)<>'-'),
  "reviewed_at" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  PRIMARY KEY("id"),
  FOREIGN KEY("comment_id") REFERENCES "lv_confession_comments"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY("reviewed_by_user_id") REFERENCES "lv_users"("id") ON UPDATE RESTRICT ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_confession_continuations" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "confession_id" TEXT NOT NULL CHECK(typeof("confession_id") IN ('text','null')) CHECK(substr("confession_id",1,1)<>'-'),
  "public_id" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "public_revision_id" TEXT CHECK(typeof("public_revision_id") IN ('text','null')) CHECK(substr("public_revision_id",1,1)<>'-'),
  "lock_version" INTEGER NOT NULL CHECK(substr("lock_version",1,1)<>'-'),
  "visibility_version" TEXT NOT NULL CHECK(typeof("visibility_version") IN ('text','null')) CHECK(substr("visibility_version",1,1)<>'-'),
  "published_at" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  PRIMARY KEY("id"),
  FOREIGN KEY("confession_id") REFERENCES "lv_confessions"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY("public_revision_id") REFERENCES "lv_confession_continuation_revisions"("id") ON UPDATE RESTRICT ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_confession_continuation_revisions" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "continuation_id" TEXT NOT NULL CHECK(typeof("continuation_id") IN ('text','null')) CHECK(substr("continuation_id",1,1)<>'-'),
  "revision" INTEGER NOT NULL CHECK(substr("revision",1,1)<>'-'),
  "body" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "reviewed_by_user_id" TEXT CHECK(typeof("reviewed_by_user_id") IN ('text','null')) CHECK(substr("reviewed_by_user_id",1,1)<>'-'),
  "reviewed_at" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  PRIMARY KEY("id"),
  FOREIGN KEY("continuation_id") REFERENCES "lv_confession_continuations"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY("reviewed_by_user_id") REFERENCES "lv_users"("id") ON UPDATE RESTRICT ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_confession_follows" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "user_id" TEXT NOT NULL CHECK(typeof("user_id") IN ('text','null')) CHECK(substr("user_id",1,1)<>'-'),
  "confession_id" TEXT NOT NULL CHECK(typeof("confession_id") IN ('text','null')) CHECK(substr("confession_id",1,1)<>'-'),
  "created_at" TEXT NOT NULL,
  PRIMARY KEY("id"),
  FOREIGN KEY("confession_id") REFERENCES "lv_confessions"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY("user_id") REFERENCES "lv_users"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_confession_ownerships" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "confession_id" TEXT NOT NULL CHECK(typeof("confession_id") IN ('text','null')) CHECK(substr("confession_id",1,1)<>'-'),
  "user_id" TEXT CHECK(typeof("user_id") IN ('text','null')) CHECK(substr("user_id",1,1)<>'-'),
  "session_token_hash" TEXT,
  "owner_token_hash" TEXT NOT NULL,
  "recovery_token_hash" TEXT NOT NULL,
  "credential_version" INTEGER NOT NULL CHECK(substr("credential_version",1,1)<>'-'),
  "created_at" TEXT,
  "updated_at" TEXT,
  "device_token_hash" TEXT,
  PRIMARY KEY("id"),
  FOREIGN KEY("confession_id") REFERENCES "lv_confessions"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY("user_id") REFERENCES "lv_users"("id") ON UPDATE RESTRICT ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_confession_participants" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "confession_id" TEXT NOT NULL CHECK(typeof("confession_id") IN ('text','null')) CHECK(substr("confession_id",1,1)<>'-'),
  "participant_hash" TEXT NOT NULL,
  "author_alias" TEXT NOT NULL,
  "created_at" TEXT,
  "updated_at" TEXT,
  PRIMARY KEY("id"),
  FOREIGN KEY("confession_id") REFERENCES "lv_confessions"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_confession_readers" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "confession_id" TEXT NOT NULL CHECK(typeof("confession_id") IN ('text','null')) CHECK(substr("confession_id",1,1)<>'-'),
  "reader_hash" TEXT NOT NULL,
  "last_seen_at" TEXT,
  PRIMARY KEY("id"),
  FOREIGN KEY("confession_id") REFERENCES "lv_confessions"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_confession_revisions" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "confession_id" TEXT NOT NULL CHECK(typeof("confession_id") IN ('text','null')) CHECK(substr("confession_id",1,1)<>'-'),
  "revision" INTEGER NOT NULL CHECK(substr("revision",1,1)<>'-'),
  "title" TEXT,
  "author_display_name" TEXT,
  "body" TEXT NOT NULL,
  "category_key" TEXT,
  "response_expectation" TEXT,
  "status" TEXT NOT NULL,
  "created_at" TEXT,
  "updated_at" TEXT,
  "reviewed_by_user_id" TEXT CHECK(typeof("reviewed_by_user_id") IN ('text','null')) CHECK(substr("reviewed_by_user_id",1,1)<>'-'),
  "reviewed_at" TEXT,
  "moderator_message" TEXT,
  "subtopic_key" TEXT,
  PRIMARY KEY("id"),
  FOREIGN KEY("confession_id") REFERENCES "lv_confessions"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY("reviewed_by_user_id") REFERENCES "lv_users"("id") ON UPDATE RESTRICT ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_confession_search_documents" (
  "confession_id" TEXT NOT NULL CHECK(typeof("confession_id") IN ('text','null')) CHECK(substr("confession_id",1,1)<>'-'),
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  PRIMARY KEY("confession_id"),
  FOREIGN KEY("confession_id") REFERENCES "lv_confessions"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_confession_search_grams" (
  "locale" TEXT NOT NULL,
  "gram" TEXT NOT NULL,
  "confession_id" TEXT NOT NULL CHECK(typeof("confession_id") IN ('text','null')) CHECK(substr("confession_id",1,1)<>'-'),
  PRIMARY KEY("locale","gram","confession_id"),
  FOREIGN KEY("confession_id") REFERENCES "lv_confession_search_documents"("confession_id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_confession_subtopics" (
  "confession_id" TEXT NOT NULL CHECK(typeof("confession_id") IN ('text','null')) CHECK(substr("confession_id",1,1)<>'-'),
  "revision_id" TEXT NOT NULL CHECK(typeof("revision_id") IN ('text','null')) CHECK(substr("revision_id",1,1)<>'-'),
  "locale" TEXT NOT NULL,
  "category_key" TEXT NOT NULL,
  "subtopic_key" TEXT,
  "content_hash" TEXT NOT NULL,
  "method" TEXT NOT NULL,
  "created_at" TEXT,
  "updated_at" TEXT,
  PRIMARY KEY("confession_id"),
  FOREIGN KEY("confession_id") REFERENCES "lv_confessions"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY("revision_id") REFERENCES "lv_confession_revisions"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_confession_support_reactions" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "confession_id" TEXT NOT NULL CHECK(typeof("confession_id") IN ('text','null')) CHECK(substr("confession_id",1,1)<>'-'),
  "participant_hash" TEXT NOT NULL,
  "is_active" INTEGER NOT NULL,
  "last_idempotency_hash" TEXT,
  "last_payload_fingerprint" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  PRIMARY KEY("id"),
  FOREIGN KEY("confession_id") REFERENCES "lv_confessions"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_editorial_calendar" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "grant_id" TEXT CHECK(typeof("grant_id") IN ('text','null')) CHECK(substr("grant_id",1,1)<>'-'),
  "submission_hash" TEXT NOT NULL,
  "fingerprint" TEXT NOT NULL,
  "locale" TEXT NOT NULL,
  "category_key" TEXT NOT NULL,
  "publish_at" TEXT NOT NULL,
  "ciphertext" TEXT,
  "status" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL CHECK(substr("attempts",1,1)<>'-'),
  "confession_id" TEXT CHECK(typeof("confession_id") IN ('text','null')) CHECK(substr("confession_id",1,1)<>'-'),
  "created_at" TEXT,
  "updated_at" TEXT,
  PRIMARY KEY("id"),
  FOREIGN KEY("confession_id") REFERENCES "lv_confessions"("id") ON UPDATE RESTRICT ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY("grant_id") REFERENCES "lv_moderator_grants"("id") ON UPDATE RESTRICT ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_failed_jobs" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "uuid" TEXT NOT NULL,
  "connection" TEXT NOT NULL,
  "queue" TEXT NOT NULL,
  "payload" TEXT NOT NULL,
  "exception" TEXT NOT NULL,
  "failed_at" TEXT NOT NULL,
  PRIMARY KEY("id")
);
CREATE TABLE "lv_growth_discover_daily" (
  "site_key" TEXT NOT NULL,
  "day" TEXT NOT NULL,
  "clicks" TEXT NOT NULL CHECK(typeof("clicks") IN ('text','null')) CHECK(substr("clicks",1,1)<>'-'),
  "impressions" TEXT NOT NULL CHECK(typeof("impressions") IN ('text','null')) CHECK(substr("impressions",1,1)<>'-'),
  "fetched_at" TEXT NOT NULL,
  PRIMARY KEY("site_key","day")
);
CREATE TABLE "lv_growth_months" (
  "month" TEXT NOT NULL,
  "locale" TEXT NOT NULL,
  "indexed_pages" TEXT CHECK(typeof("indexed_pages") IN ('text','null')) CHECK(substr("indexed_pages",1,1)<>'-'),
  "impressions" TEXT CHECK(typeof("impressions") IN ('text','null')) CHECK(substr("impressions",1,1)<>'-'),
  "clicks" TEXT CHECK(typeof("clicks") IN ('text','null')) CHECK(substr("clicks",1,1)<>'-'),
  "ad_impressions" TEXT CHECK(typeof("ad_impressions") IN ('text','null')) CHECK(substr("ad_impressions",1,1)<>'-'),
  "earnings" TEXT,
  "currency" TEXT,
  "search_updated_at" TEXT,
  "ads_updated_at" TEXT,
  "measured_responses" TEXT CHECK(typeof("measured_responses") IN ('text','null')) CHECK(substr("measured_responses",1,1)<>'-'),
  "ad_responses" TEXT CHECK(typeof("ad_responses") IN ('text','null')) CHECK(substr("ad_responses",1,1)<>'-'),
  "ad_page_views" TEXT CHECK(typeof("ad_page_views") IN ('text','null')) CHECK(substr("ad_page_views",1,1)<>'-'),
  "active_view_pct" TEXT,
  PRIMARY KEY("month","locale")
);
CREATE TABLE "lv_growth_search_countries" (
  "month" TEXT NOT NULL,
  "locale" TEXT NOT NULL,
  "country" TEXT NOT NULL,
  "impressions" TEXT NOT NULL CHECK(typeof("impressions") IN ('text','null')) CHECK(substr("impressions",1,1)<>'-'),
  "clicks" TEXT NOT NULL CHECK(typeof("clicks") IN ('text','null')) CHECK(substr("clicks",1,1)<>'-'),
  "fetched_at" TEXT NOT NULL,
  PRIMARY KEY("month","locale","country")
);
CREATE TABLE "lv_growth_search_performance" (
  "site_key" TEXT NOT NULL,
  "locale" TEXT NOT NULL,
  "period" TEXT NOT NULL,
  "clicks" TEXT NOT NULL CHECK(typeof("clicks") IN ('text','null')) CHECK(substr("clicks",1,1)<>'-'),
  "impressions" TEXT NOT NULL CHECK(typeof("impressions") IN ('text','null')) CHECK(substr("impressions",1,1)<>'-'),
  "position" TEXT,
  "incomplete" INTEGER NOT NULL,
  "fetched_at" TEXT NOT NULL,
  PRIMARY KEY("site_key","period","locale")
);
CREATE TABLE "lv_growth_search_topics" (
  "site_key" TEXT NOT NULL,
  "month" TEXT NOT NULL,
  "locale" TEXT NOT NULL,
  "country" TEXT NOT NULL,
  "category_key" TEXT NOT NULL,
  "intent" TEXT NOT NULL,
  "impressions" TEXT NOT NULL CHECK(typeof("impressions") IN ('text','null')) CHECK(substr("impressions",1,1)<>'-'),
  "clicks" TEXT NOT NULL CHECK(typeof("clicks") IN ('text','null')) CHECK(substr("clicks",1,1)<>'-'),
  "fetched_at" TEXT NOT NULL,
  PRIMARY KEY("site_key","month","locale","country","category_key","intent")
);
CREATE TABLE "lv_indexnow_deliveries" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "moderation_outbox_id" TEXT NOT NULL CHECK(typeof("moderation_outbox_id") IN ('text','null')) CHECK(substr("moderation_outbox_id",1,1)<>'-'),
  "event_key" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL CHECK(substr("attempts",1,1)<>'-'),
  "next_attempt_at" TEXT,
  "claimed_until" TEXT,
  "delivered_at" TEXT,
  "failed_at" TEXT,
  "response_code" INTEGER CHECK(substr("response_code",1,1)<>'-'),
  "last_error_code" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "site_key" TEXT,
  PRIMARY KEY("id"),
  FOREIGN KEY("moderation_outbox_id") REFERENCES "lv_moderation_outbox"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_jobs" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "queue" TEXT NOT NULL,
  "payload" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL CHECK(substr("attempts",1,1)<>'-'),
  "reserved_at" INTEGER CHECK(substr("reserved_at",1,1)<>'-'),
  "available_at" INTEGER NOT NULL CHECK(substr("available_at",1,1)<>'-'),
  "created_at" INTEGER NOT NULL CHECK(substr("created_at",1,1)<>'-'),
  PRIMARY KEY("id")
);
CREATE TABLE "lv_job_batches" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "total_jobs" INTEGER NOT NULL,
  "pending_jobs" INTEGER NOT NULL,
  "failed_jobs" INTEGER NOT NULL,
  "failed_job_ids" TEXT NOT NULL,
  "options" TEXT,
  "cancelled_at" INTEGER,
  "created_at" INTEGER NOT NULL,
  "finished_at" INTEGER,
  PRIMARY KEY("id")
);
CREATE TABLE "lv_migrations" (
  "id" INTEGER NOT NULL CHECK(substr("id",1,1)<>'-'),
  "migration" TEXT NOT NULL,
  "batch" INTEGER NOT NULL,
  PRIMARY KEY("id")
);
CREATE TABLE "lv_moderation_appeals" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "target_type" TEXT NOT NULL,
  "target_id" TEXT NOT NULL CHECK(typeof("target_id") IN ('text','null')) CHECK(substr("target_id",1,1)<>'-'),
  "confession_id" TEXT NOT NULL CHECK(typeof("confession_id") IN ('text','null')) CHECK(substr("confession_id",1,1)<>'-'),
  "hide_audit_id" TEXT NOT NULL CHECK(typeof("hide_audit_id") IN ('text','null')) CHECK(substr("hide_audit_id",1,1)<>'-'),
  "owner_hash" TEXT NOT NULL,
  "idempotency_hash" TEXT NOT NULL,
  "payload_fingerprint" TEXT NOT NULL,
  "details" TEXT,
  "status" TEXT NOT NULL,
  "resolution" TEXT,
  "reviewed_by_user_id" TEXT CHECK(typeof("reviewed_by_user_id") IN ('text','null')) CHECK(substr("reviewed_by_user_id",1,1)<>'-'),
  "resolution_audit_id" TEXT CHECK(typeof("resolution_audit_id") IN ('text','null')) CHECK(substr("resolution_audit_id",1,1)<>'-'),
  "lock_version" INTEGER NOT NULL CHECK(substr("lock_version",1,1)<>'-'),
  "reviewed_at" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "staff_assignee_id" TEXT CHECK(typeof("staff_assignee_id") IN ('text','null')) CHECK(substr("staff_assignee_id",1,1)<>'-'),
  PRIMARY KEY("id"),
  FOREIGN KEY("confession_id") REFERENCES "lv_confessions"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY("hide_audit_id") REFERENCES "lv_moderation_audits"("id") ON UPDATE RESTRICT ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY("resolution_audit_id") REFERENCES "lv_moderation_audits"("id") ON UPDATE RESTRICT ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY("reviewed_by_user_id") REFERENCES "lv_users"("id") ON UPDATE RESTRICT ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY("staff_assignee_id") REFERENCES "lv_users"("id") ON UPDATE RESTRICT ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_moderation_audits" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "actor_user_id" TEXT CHECK(typeof("actor_user_id") IN ('text','null')) CHECK(substr("actor_user_id",1,1)<>'-'),
  "grant_snapshot" TEXT,
  "target_type" TEXT NOT NULL,
  "target_key" TEXT NOT NULL,
  "target_public_id" TEXT,
  "revision_id" TEXT CHECK(typeof("revision_id") IN ('text','null')) CHECK(substr("revision_id",1,1)<>'-'),
  "decision" TEXT NOT NULL,
  "reason_code" TEXT,
  "reason" TEXT,
  "internal_note_hash" TEXT,
  "author_message_hash" TEXT,
  "previous_state" TEXT,
  "new_state" TEXT,
  "expected_lock_version" INTEGER CHECK(substr("expected_lock_version",1,1)<>'-'),
  "resulting_lock_version" INTEGER CHECK(substr("resulting_lock_version",1,1)<>'-'),
  "previous_public_revision_hash" TEXT,
  "new_public_revision_hash" TEXT,
  "idempotency_hash" TEXT,
  "idempotency_fingerprint" TEXT,
  "request_id" TEXT,
  "created_at" TEXT NOT NULL,
  PRIMARY KEY("id"),
  CHECK("grant_snapshot" IS NULL OR json_valid("grant_snapshot")),
  FOREIGN KEY("actor_user_id") REFERENCES "lv_users"("id") ON UPDATE RESTRICT ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_moderation_outbox" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "event_key" TEXT NOT NULL,
  "target_public_id" TEXT NOT NULL,
  "event_type" TEXT NOT NULL,
  "visibility_version" TEXT NOT NULL CHECK(typeof("visibility_version") IN ('text','null')) CHECK(substr("visibility_version",1,1)<>'-'),
  "revision_id" TEXT CHECK(typeof("revision_id") IN ('text','null')) CHECK(substr("revision_id",1,1)<>'-'),
  "revision_hash" TEXT,
  "locale" TEXT NOT NULL,
  "category_key" TEXT,
  "occurred_at" TEXT NOT NULL,
  "dispatched_at" TEXT,
  "attempts" INTEGER NOT NULL CHECK(substr("attempts",1,1)<>'-'),
  "last_error_code" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  PRIMARY KEY("id")
);
CREATE TABLE "lv_moderator_grants" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "user_id" TEXT NOT NULL CHECK(typeof("user_id") IN ('text','null')) CHECK(substr("user_id",1,1)<>'-'),
  "role" TEXT NOT NULL,
  "locale" TEXT NOT NULL,
  "is_active" INTEGER NOT NULL,
  "granted_by_user_id" TEXT CHECK(typeof("granted_by_user_id") IN ('text','null')) CHECK(substr("granted_by_user_id",1,1)<>'-'),
  "changed_by_user_id" TEXT CHECK(typeof("changed_by_user_id") IN ('text','null')) CHECK(substr("changed_by_user_id",1,1)<>'-'),
  "reason" TEXT NOT NULL,
  "revoked_at" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  PRIMARY KEY("id"),
  FOREIGN KEY("changed_by_user_id") REFERENCES "lv_users"("id") ON UPDATE RESTRICT ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY("granted_by_user_id") REFERENCES "lv_users"("id") ON UPDATE RESTRICT ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY("user_id") REFERENCES "lv_users"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_moderator_mfas" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "user_id" TEXT NOT NULL CHECK(typeof("user_id") IN ('text','null')) CHECK(substr("user_id",1,1)<>'-'),
  "secret_ciphertext" TEXT,
  "pending_secret_ciphertext" TEXT,
  "confirmed_at" TEXT,
  "last_counter" TEXT CHECK(typeof("last_counter") IN ('text','null')) CHECK(substr("last_counter",1,1)<>'-'),
  "created_at" TEXT,
  "updated_at" TEXT,
  PRIMARY KEY("id"),
  FOREIGN KEY("user_id") REFERENCES "lv_users"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_moderator_recovery_codes" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "user_id" TEXT NOT NULL CHECK(typeof("user_id") IN ('text','null')) CHECK(substr("user_id",1,1)<>'-'),
  "code_hash" TEXT NOT NULL,
  "used_at" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  PRIMARY KEY("id"),
  FOREIGN KEY("user_id") REFERENCES "lv_users"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_participation_idempotencies" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "idempotency_hash" TEXT NOT NULL,
  "payload_fingerprint" TEXT NOT NULL,
  "target_type" TEXT NOT NULL,
  "target_id" TEXT NOT NULL CHECK(typeof("target_id") IN ('text','null')) CHECK(substr("target_id",1,1)<>'-'),
  "action" TEXT NOT NULL,
  "created_at" TEXT NOT NULL,
  PRIMARY KEY("id")
);
CREATE TABLE "lv_participation_outbox" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "event_key" TEXT NOT NULL,
  "confession_id" TEXT NOT NULL CHECK(typeof("confession_id") IN ('text','null')) CHECK(substr("confession_id",1,1)<>'-'),
  "event_type" TEXT NOT NULL,
  "visibility_version" TEXT NOT NULL CHECK(typeof("visibility_version") IN ('text','null')) CHECK(substr("visibility_version",1,1)<>'-'),
  "target_id" TEXT CHECK(typeof("target_id") IN ('text','null')) CHECK(substr("target_id",1,1)<>'-'),
  "follower_cursor_id" TEXT CHECK(typeof("follower_cursor_id") IN ('text','null')) CHECK(substr("follower_cursor_id",1,1)<>'-'),
  "occurred_at" TEXT NOT NULL,
  "dispatched_at" TEXT,
  "attempts" INTEGER NOT NULL CHECK(substr("attempts",1,1)<>'-'),
  "last_error_code" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  PRIMARY KEY("id"),
  FOREIGN KEY("confession_id") REFERENCES "lv_confessions"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_password_reset_tokens" (
  "email" TEXT NOT NULL,
  "token" TEXT NOT NULL,
  "created_at" TEXT,
  PRIMARY KEY("email")
);
CREATE TABLE "lv_provider_costs" (
  "month" TEXT NOT NULL,
  "project_hash" TEXT NOT NULL,
  "reported_microcents" TEXT NOT NULL CHECK(typeof("reported_microcents") IN ('text','null')),
  "estimated_microcents" TEXT CHECK(typeof("estimated_microcents") IN ('text','null')) CHECK(substr("estimated_microcents",1,1)<>'-'),
  "checked_at" TEXT NOT NULL,
  PRIMARY KEY("month")
);
CREATE TABLE "lv_public_traffic_months" (
  "month" TEXT NOT NULL,
  "locale" TEXT NOT NULL,
  "surface" TEXT NOT NULL,
  "responses" TEXT NOT NULL CHECK(typeof("responses") IN ('text','null')) CHECK(substr("responses",1,1)<>'-'),
  "slot_responses" TEXT NOT NULL CHECK(typeof("slot_responses") IN ('text','null')) CHECK(substr("slot_responses",1,1)<>'-'),
  PRIMARY KEY("month","locale","surface")
);
CREATE TABLE "lv_report_groups" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "target_type" TEXT NOT NULL,
  "target_id" TEXT NOT NULL CHECK(typeof("target_id") IN ('text','null')) CHECK(substr("target_id",1,1)<>'-'),
  "confession_id" TEXT NOT NULL CHECK(typeof("confession_id") IN ('text','null')) CHECK(substr("confession_id",1,1)<>'-'),
  "channel" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "priority" TEXT NOT NULL,
  "report_count" INTEGER NOT NULL CHECK(substr("report_count",1,1)<>'-'),
  "last_reason_code" TEXT NOT NULL,
  "lock_version" INTEGER NOT NULL CHECK(substr("lock_version",1,1)<>'-'),
  "resolved_by_user_id" TEXT CHECK(typeof("resolved_by_user_id") IN ('text','null')) CHECK(substr("resolved_by_user_id",1,1)<>'-'),
  "resolution" TEXT,
  "first_reported_at" TEXT NOT NULL,
  "last_reported_at" TEXT NOT NULL,
  "resolved_at" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "staff_assignee_id" TEXT CHECK(typeof("staff_assignee_id") IN ('text','null')) CHECK(substr("staff_assignee_id",1,1)<>'-'),
  "review_started_at" TEXT,
  "urgent_reason" TEXT,
  PRIMARY KEY("id"),
  FOREIGN KEY("confession_id") REFERENCES "lv_confessions"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY("resolved_by_user_id") REFERENCES "lv_users"("id") ON UPDATE RESTRICT ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY("staff_assignee_id") REFERENCES "lv_users"("id") ON UPDATE RESTRICT ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_report_submissions" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "report_group_id" TEXT NOT NULL CHECK(typeof("report_group_id") IN ('text','null')) CHECK(substr("report_group_id",1,1)<>'-'),
  "reporter_hash" TEXT NOT NULL,
  "idempotency_hash" TEXT NOT NULL,
  "payload_fingerprint" TEXT NOT NULL,
  "reason_code" TEXT NOT NULL,
  "details" TEXT,
  "created_at" TEXT NOT NULL,
  PRIMARY KEY("id"),
  FOREIGN KEY("report_group_id") REFERENCES "lv_report_groups"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_scheduled_job_statuses" (
  "job" TEXT NOT NULL,
  "succeeded_at" TEXT,
  "failed_at" TEXT,
  PRIMARY KEY("job")
);
CREATE TABLE "lv_search_evidence" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "site_key" TEXT NOT NULL,
  "confession_id" TEXT NOT NULL CHECK(typeof("confession_id") IN ('text','null')) CHECK(substr("confession_id",1,1)<>'-'),
  "visibility_version" TEXT NOT NULL CHECK(typeof("visibility_version") IN ('text','null')) CHECK(substr("visibility_version",1,1)<>'-'),
  "public_revision_id" TEXT NOT NULL CHECK(typeof("public_revision_id") IN ('text','null')) CHECK(substr("public_revision_id",1,1)<>'-'),
  "engine" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "signal" TEXT NOT NULL,
  "value" TEXT CHECK(typeof("value") IN ('text','null')) CHECK(substr("value",1,1)<>'-'),
  "observed_at" TEXT NOT NULL,
  "created_at" TEXT NOT NULL,
  "fingerprint" TEXT NOT NULL,
  PRIMARY KEY("id"),
  FOREIGN KEY("confession_id") REFERENCES "lv_confessions"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_search_sync_state" (
  "site_key" TEXT NOT NULL,
  "task" TEXT NOT NULL,
  "work_day" TEXT,
  "attempts" INTEGER NOT NULL CHECK(substr("attempts",1,1)<>'-'),
  "attempted_at" TEXT,
  "completed_at" TEXT,
  "last_issue" TEXT,
  PRIMARY KEY("site_key","task")
);
CREATE TABLE "lv_search_url_checks" (
  "confession_id" TEXT NOT NULL CHECK(typeof("confession_id") IN ('text','null')) CHECK(substr("confession_id",1,1)<>'-'),
  "site_key" TEXT NOT NULL,
  "visibility_version" TEXT NOT NULL CHECK(typeof("visibility_version") IN ('text','null')) CHECK(substr("visibility_version",1,1)<>'-'),
  "indexed" INTEGER NOT NULL,
  "checked_at" TEXT NOT NULL,
  "reason" TEXT,
  "first_pass_seconds" TEXT CHECK(typeof("first_pass_seconds") IN ('text','null')) CHECK(substr("first_pass_seconds",1,1)<>'-'),
  "last_crawled_at" TEXT,
  "first_fresh_pass_seconds" TEXT CHECK(typeof("first_fresh_pass_seconds") IN ('text','null')) CHECK(substr("first_fresh_pass_seconds",1,1)<>'-'),
  "observed_windows" TEXT,
  PRIMARY KEY("confession_id","site_key"),
  CHECK("observed_windows" IS NULL OR json_valid("observed_windows")),
  FOREIGN KEY("confession_id") REFERENCES "lv_confessions"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_seo_check_results" (
  "locale" TEXT NOT NULL,
  "checked_at" TEXT NOT NULL,
  "checked" TEXT NOT NULL CHECK(typeof("checked") IN ('text','null')) CHECK(substr("checked",1,1)<>'-'),
  "unavailable" TEXT NOT NULL CHECK(typeof("unavailable") IN ('text','null')) CHECK(substr("unavailable",1,1)<>'-'),
  "wrong_canonical" TEXT NOT NULL CHECK(typeof("wrong_canonical") IN ('text','null')) CHECK(substr("wrong_canonical",1,1)<>'-'),
  "not_indexable" TEXT NOT NULL CHECK(typeof("not_indexable") IN ('text','null')) CHECK(substr("not_indexable",1,1)<>'-'),
  "missing_link" TEXT NOT NULL CHECK(typeof("missing_link") IN ('text','null')) CHECK(substr("missing_link",1,1)<>'-'),
  "sitemap_errors" TEXT NOT NULL CHECK(typeof("sitemap_errors") IN ('text','null')) CHECK(substr("sitemap_errors",1,1)<>'-'),
  "origin_hash" TEXT,
  "privacy" TEXT CHECK(typeof("privacy") IN ('text','null')) CHECK(substr("privacy",1,1)<>'-'),
  "service_error" TEXT CHECK(typeof("service_error") IN ('text','null')) CHECK(substr("service_error",1,1)<>'-'),
  "samples" TEXT,
  PRIMARY KEY("locale"),
  CHECK("samples" IS NULL OR json_valid("samples"))
);
CREATE TABLE "lv_sessions" (
  "id" TEXT NOT NULL,
  "user_id" TEXT CHECK(typeof("user_id") IN ('text','null')) CHECK(substr("user_id",1,1)<>'-'),
  "ip_address" TEXT,
  "user_agent" TEXT,
  "payload" TEXT NOT NULL,
  "last_activity" INTEGER NOT NULL,
  PRIMARY KEY("id")
);
CREATE TABLE "lv_site_integration_settings" (
  "id" INTEGER NOT NULL CHECK(substr("id",1,1)<>'-'),
  "ga4_enabled" INTEGER NOT NULL,
  "ga4_measurement_id" TEXT,
  "ads_enabled" INTEGER NOT NULL,
  "adsense_client_id" TEXT,
  "story_slot_enabled" INTEGER NOT NULL,
  "story_slot_id" TEXT,
  "updated_by_user_id" TEXT CHECK(typeof("updated_by_user_id") IN ('text','null')) CHECK(substr("updated_by_user_id",1,1)<>'-'),
  "lock_version" INTEGER NOT NULL CHECK(substr("lock_version",1,1)<>'-'),
  "created_at" TEXT,
  "updated_at" TEXT,
  "ads_txt_enabled" INTEGER NOT NULL,
  "mobile_story_slot_id" TEXT,
  "home_slot_enabled" INTEGER NOT NULL,
  "home_slot_id" TEXT,
  "mobile_home_slot_id" TEXT,
  "topic_slot_enabled" INTEGER NOT NULL,
  "topic_slot_id" TEXT,
  "mobile_topic_slot_id" TEXT,
  PRIMARY KEY("id"),
  FOREIGN KEY("updated_by_user_id") REFERENCES "lv_users"("id") ON UPDATE RESTRICT ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "lv_users" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "name" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "email_verified_at" TEXT,
  "password" TEXT NOT NULL,
  "remember_token" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "preferred_locale" TEXT NOT NULL,
  "in_app_notifications" INTEGER NOT NULL,
  "email_notifications" INTEGER NOT NULL,
  "staff_enrolled_at" TEXT,
  PRIMARY KEY("id")
);
CREATE TABLE "lv_user_notifications" (
  "id" TEXT NOT NULL CHECK(typeof("id") IN ('text','null')) CHECK(substr("id",1,1)<>'-'),
  "user_id" TEXT NOT NULL CHECK(typeof("user_id") IN ('text','null')) CHECK(substr("user_id",1,1)<>'-'),
  "event_key" TEXT NOT NULL,
  "event_type" TEXT NOT NULL,
  "in_app" INTEGER NOT NULL,
  "read_at" TEXT,
  "email_sent_at" TEXT,
  "email_skipped_at" TEXT,
  "email_claimed_at" TEXT,
  "email_attempts" INTEGER NOT NULL CHECK(substr("email_attempts",1,1)<>'-'),
  "last_error_code" TEXT,
  "created_at" TEXT NOT NULL,
  "email_next_attempt_at" TEXT,
  "email_failed_at" TEXT,
  PRIMARY KEY("id"),
  FOREIGN KEY("user_id") REFERENCES "lv_users"("id") ON UPDATE RESTRICT ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
CREATE UNIQUE INDEX "idx_ai_production_rules_ai_production_rules_locale_category_kind_unique" ON "lv_ai_production_rules"("locale","category","kind");
CREATE UNIQUE INDEX "idx_ai_production_tasks_ai_daily_slot" ON "lv_ai_production_tasks"("day","locale","category","kind","slot");
CREATE INDEX "idx_ai_production_tasks_ai_editor_samples" ON "lv_ai_production_tasks"("editor_scope","locale","kind","day");
CREATE INDEX "idx_ai_production_tasks_ai_production_tasks_batch_id_index" ON "lv_ai_production_tasks"("batch_id");
CREATE INDEX "idx_ai_production_tasks_ai_production_tasks_day_status_index" ON "lv_ai_production_tasks"("day","status");
CREATE UNIQUE INDEX "idx_ai_production_tasks_ai_production_tasks_fingerprint_unique" ON "lv_ai_production_tasks"("fingerprint");
CREATE INDEX "idx_ai_production_tasks_ai_production_tasks_locale_kind_id_index" ON "lv_ai_production_tasks"("locale","kind","id");
CREATE INDEX "idx_ai_production_tasks_ai_production_tasks_parent_id_index" ON "lv_ai_production_tasks"("parent_id");
CREATE UNIQUE INDEX "idx_ai_production_tasks_ai_production_tasks_premise_hash_unique" ON "lv_ai_production_tasks"("premise_hash");
CREATE UNIQUE INDEX "idx_ai_production_tasks_ai_production_tasks_title_hash_unique" ON "lv_ai_production_tasks"("title_hash");
CREATE INDEX "idx_ai_production_tasks_production_history" ON "lv_ai_production_tasks"("day","locale","kind","category");
CREATE INDEX "idx_ai_production_tasks_production_recent_stories" ON "lv_ai_production_tasks"("kind","id");
CREATE UNIQUE INDEX "idx_ai_reviews_ai_reviews_kind_revision_id_unique" ON "lv_ai_reviews"("kind","revision_id");
CREATE INDEX "idx_ai_reviews_ai_reviews_locale_sample_id_index" ON "lv_ai_reviews"("locale","sample","id");
CREATE INDEX "idx_ai_reviews_ai_reviews_locale_verdict_id_index" ON "lv_ai_reviews"("locale","verdict","id");
CREATE INDEX "idx_ai_reviews_ai_reviews_scope_state_id_index" ON "lv_ai_reviews"("scope","state","id");
CREATE INDEX "idx_ai_reviews_ai_reviews_state_created_at_index" ON "lv_ai_reviews"("state","created_at");
CREATE INDEX "idx_automation_usage_automation_usage_day_purpose_index" ON "lv_automation_usage"("day","purpose");
CREATE INDEX "idx_automation_usage_automation_usage_production_task_id_index" ON "lv_automation_usage"("production_task_id");
CREATE INDEX "idx_automation_usage_usage_state_time" ON "lv_automation_usage"("status","created_at");
CREATE INDEX "idx_automation_usage_usage_utc_time" ON "lv_automation_usage"("created_at");
CREATE UNIQUE INDEX "idx_bulk_import_rows_bulk_original_unique" ON "lv_bulk_import_rows"("fingerprint","original");
CREATE INDEX "idx_cache_cache_expiration_index" ON "lv_cache"("expiration");
CREATE INDEX "idx_cache_locks_cache_locks_expiration_index" ON "lv_cache_locks"("expiration");
CREATE UNIQUE INDEX "idx_comment_ownerships_comment_ownerships_comment_id_unique" ON "lv_comment_ownerships"("comment_id");
CREATE INDEX "idx_comment_ownerships_comment_ownerships_device_token_hash_index" ON "lv_comment_ownerships"("device_token_hash");
CREATE INDEX "idx_comment_ownerships_comment_ownerships_owner_token_hash_index" ON "lv_comment_ownerships"("owner_token_hash");
CREATE INDEX "idx_comment_ownerships_comment_ownerships_recovery_token_hash_index" ON "lv_comment_ownerships"("recovery_token_hash");
CREATE INDEX "idx_comment_ownerships_comment_ownerships_session_token_hash_index" ON "lv_comment_ownerships"("session_token_hash");
CREATE INDEX "idx_comment_ownerships_comment_owner_account" ON "lv_comment_ownerships"("user_id","comment_id");
CREATE UNIQUE INDEX "idx_comment_responses_comment_responses_comment_id_unique" ON "lv_comment_responses"("comment_id");
CREATE INDEX "idx_comment_responses_comment_responses_public_revision_id_foreign" ON "lv_comment_responses"("public_revision_id");
CREATE UNIQUE INDEX "idx_comment_response_revisions_comment_response_revisions_response_id_revision_unique" ON "lv_comment_response_revisions"("response_id","revision");
CREATE INDEX "idx_comment_response_revisions_comment_response_revisions_reviewed_by_user_id_foreign" ON "lv_comment_response_revisions"("reviewed_by_user_id");
CREATE INDEX "idx_comment_response_revisions_comment_response_revisions_status_created_at_index" ON "lv_comment_response_revisions"("status","created_at");
CREATE UNIQUE INDEX "idx_confessions_confessions_author_alias_unique" ON "lv_confessions"("author_alias");
CREATE INDEX "idx_confessions_confessions_category_support" ON "lv_confessions"("locale","category_key","status","support_count","published_at","id");
CREATE INDEX "idx_confessions_confessions_first_published_at_origin_index" ON "lv_confessions"("first_published_at","origin");
CREATE INDEX "idx_confessions_confessions_prunable_participation" ON "lv_confessions"("status","participation_pruned_at","deleted_at");
CREATE INDEX "idx_confessions_confessions_public_category_feed" ON "lv_confessions"("locale","category_key","status","published_at","id");
CREATE INDEX "idx_confessions_confessions_public_feed" ON "lv_confessions"("locale","status","published_at","id");
CREATE UNIQUE INDEX "idx_confessions_confessions_public_id_unique" ON "lv_confessions"("public_id");
CREATE INDEX "idx_confessions_confessions_public_origin_feed" ON "lv_confessions"("locale","status","origin","published_at","id");
CREATE INDEX "idx_confessions_confessions_public_revision_id_foreign" ON "lv_confessions"("public_revision_id");
CREATE INDEX "idx_confessions_confessions_public_sitemap" ON "lv_confessions"("locale","status","public_updated_at","id");
CREATE INDEX "idx_confessions_confessions_published_at_index" ON "lv_confessions"("published_at");
CREATE INDEX "idx_confessions_confessions_staff_assignee_id_status_index" ON "lv_confessions"("staff_assignee_id","status");
CREATE UNIQUE INDEX "idx_confessions_confessions_submission_key_hash_unique" ON "lv_confessions"("submission_key_hash");
CREATE INDEX "idx_confession_comments_comments_public_parent" ON "lv_confession_comments"("confession_id","status","published_at","id");
CREATE INDEX "idx_confession_comments_comment_thread_public" ON "lv_confession_comments"("parent_comment_id","status","published_at");
CREATE INDEX "idx_confession_comments_confession_comments_first_published_at_origin_index" ON "lv_confession_comments"("first_published_at","origin");
CREATE UNIQUE INDEX "idx_confession_comments_confession_comments_idempotency_hash_unique" ON "lv_confession_comments"("idempotency_hash");
CREATE UNIQUE INDEX "idx_confession_comments_confession_comments_public_id_unique" ON "lv_confession_comments"("public_id");
CREATE INDEX "idx_confession_comments_confession_comments_public_revision_id_foreign" ON "lv_confession_comments"("public_revision_id");
CREATE UNIQUE INDEX "idx_confession_comment_reactions_comment_reaction_participant_unique" ON "lv_confession_comment_reactions"("comment_id","participant_hash");
CREATE UNIQUE INDEX "idx_confession_comment_revisions_confession_comment_revisions_comment_id_revision_unique" ON "lv_confession_comment_revisions"("comment_id","revision");
CREATE INDEX "idx_confession_comment_revisions_confession_comment_revisions_reviewed_by_user_id_foreign" ON "lv_confession_comment_revisions"("reviewed_by_user_id");
CREATE INDEX "idx_confession_comment_revisions_confession_comment_revisions_status_created_at_index" ON "lv_confession_comment_revisions"("status","created_at");
CREATE UNIQUE INDEX "idx_confession_continuations_confession_continuations_public_id_unique" ON "lv_confession_continuations"("public_id");
CREATE INDEX "idx_confession_continuations_confession_continuations_public_revision_id_foreign" ON "lv_confession_continuations"("public_revision_id");
CREATE INDEX "idx_confession_continuations_continuations_public_parent" ON "lv_confession_continuations"("confession_id","status","published_at","id");
CREATE INDEX "idx_confession_continuation_revisions_confession_continuation_revisions_reviewed_by_user_id_foreign" ON "lv_confession_continuation_revisions"("reviewed_by_user_id");
CREATE INDEX "idx_confession_continuation_revisions_confession_continuation_revisions_status_created_at_index" ON "lv_confession_continuation_revisions"("status","created_at");
CREATE UNIQUE INDEX "idx_confession_continuation_revisions_continuation_revision_unique" ON "lv_confession_continuation_revisions"("continuation_id","revision");
CREATE UNIQUE INDEX "idx_confession_follows_confession_follow_once" ON "lv_confession_follows"("user_id","confession_id");
CREATE INDEX "idx_confession_follows_confession_follow_recipients" ON "lv_confession_follows"("confession_id","user_id");
CREATE UNIQUE INDEX "idx_confession_ownerships_confession_ownerships_confession_id_unique" ON "lv_confession_ownerships"("confession_id");
CREATE INDEX "idx_confession_ownerships_confession_ownerships_device_token_hash_index" ON "lv_confession_ownerships"("device_token_hash");
CREATE INDEX "idx_confession_ownerships_confession_ownerships_recovery_token_hash_index" ON "lv_confession_ownerships"("recovery_token_hash");
CREATE INDEX "idx_confession_ownerships_confession_ownerships_session_token_hash_index" ON "lv_confession_ownerships"("session_token_hash");
CREATE INDEX "idx_confession_ownerships_confession_owner_account" ON "lv_confession_ownerships"("user_id","confession_id");
CREATE UNIQUE INDEX "idx_confession_participants_confession_participant_identity_unique" ON "lv_confession_participants"("confession_id","participant_hash");
CREATE UNIQUE INDEX "idx_confession_readers_confession_readers_confession_id_reader_hash_unique" ON "lv_confession_readers"("confession_id","reader_hash");
CREATE INDEX "idx_confession_readers_confession_readers_last_seen_at_index" ON "lv_confession_readers"("last_seen_at");
CREATE UNIQUE INDEX "idx_confession_revisions_confession_revisions_confession_id_revision_unique" ON "lv_confession_revisions"("confession_id","revision");
CREATE INDEX "idx_confession_revisions_confession_revisions_reviewed_by_user_id_foreign" ON "lv_confession_revisions"("reviewed_by_user_id");
CREATE INDEX "idx_confession_revisions_confession_revisions_status_created_at_index" ON "lv_confession_revisions"("status","created_at");
CREATE INDEX "idx_confession_search_grams_confession_search_grams_confession_id_index" ON "lv_confession_search_grams"("confession_id");
CREATE INDEX "idx_confession_subtopics_confession_subtopics_revision_id_foreign" ON "lv_confession_subtopics"("revision_id");
CREATE INDEX "idx_confession_subtopics_confession_subtopic_discovery" ON "lv_confession_subtopics"("locale","category_key","subtopic_key","content_hash");
CREATE UNIQUE INDEX "idx_confession_support_reactions_confession_support_participant_unique" ON "lv_confession_support_reactions"("confession_id","participant_hash");
CREATE INDEX "idx_editorial_calendar_editorial_calendar_confession_id_foreign" ON "lv_editorial_calendar"("confession_id");
CREATE INDEX "idx_editorial_calendar_editorial_calendar_grant_id_foreign" ON "lv_editorial_calendar"("grant_id");
CREATE UNIQUE INDEX "idx_editorial_calendar_editorial_calendar_submission_hash_unique" ON "lv_editorial_calendar"("submission_hash");
CREATE INDEX "idx_editorial_calendar_editorial_due" ON "lv_editorial_calendar"("status","publish_at","id");
CREATE INDEX "idx_failed_jobs_failed_jobs_connection_queue_failed_at_index" ON "lv_failed_jobs"("connection","queue","failed_at");
CREATE UNIQUE INDEX "idx_failed_jobs_failed_jobs_uuid_unique" ON "lv_failed_jobs"("uuid");
CREATE UNIQUE INDEX "idx_indexnow_deliveries_indexnow_deliveries_event_key_unique" ON "lv_indexnow_deliveries"("event_key");
CREATE INDEX "idx_indexnow_deliveries_indexnow_deliveries_moderation_outbox_id_foreign" ON "lv_indexnow_deliveries"("moderation_outbox_id");
CREATE INDEX "idx_indexnow_deliveries_indexnow_deliveries_next_attempt_at_index" ON "lv_indexnow_deliveries"("next_attempt_at");
CREATE INDEX "idx_indexnow_deliveries_indexnow_delivery_pending" ON "lv_indexnow_deliveries"("delivered_at","failed_at","next_attempt_at");
CREATE INDEX "idx_jobs_jobs_queue_index" ON "lv_jobs"("queue");
CREATE INDEX "idx_moderation_appeals_appeal_parent_status" ON "lv_moderation_appeals"("confession_id","status");
CREATE INDEX "idx_moderation_appeals_appeal_queue_status_time" ON "lv_moderation_appeals"("status","created_at");
CREATE UNIQUE INDEX "idx_moderation_appeals_moderation_appeals_hide_audit_id_unique" ON "lv_moderation_appeals"("hide_audit_id");
CREATE UNIQUE INDEX "idx_moderation_appeals_moderation_appeals_idempotency_hash_unique" ON "lv_moderation_appeals"("idempotency_hash");
CREATE INDEX "idx_moderation_appeals_moderation_appeals_resolution_audit_id_foreign" ON "lv_moderation_appeals"("resolution_audit_id");
CREATE INDEX "idx_moderation_appeals_moderation_appeals_reviewed_by_user_id_foreign" ON "lv_moderation_appeals"("reviewed_by_user_id");
CREATE INDEX "idx_moderation_appeals_moderation_appeals_staff_assignee_id_status_index" ON "lv_moderation_appeals"("staff_assignee_id","status");
CREATE INDEX "idx_moderation_audits_moderation_audits_actor_time" ON "lv_moderation_audits"("actor_user_id","created_at");
CREATE UNIQUE INDEX "idx_moderation_audits_moderation_audits_idempotency_hash_unique" ON "lv_moderation_audits"("idempotency_hash");
CREATE INDEX "idx_moderation_audits_moderation_audits_month_actor" ON "lv_moderation_audits"("target_type","created_at","actor_user_id");
CREATE INDEX "idx_moderation_audits_moderation_audits_target_time" ON "lv_moderation_audits"("target_type","target_key","created_at");
CREATE UNIQUE INDEX "idx_moderation_outbox_moderation_outbox_event_key_unique" ON "lv_moderation_outbox"("event_key");
CREATE INDEX "idx_moderation_outbox_moderation_outbox_pending" ON "lv_moderation_outbox"("dispatched_at","occurred_at");
CREATE INDEX "idx_moderation_outbox_moderation_outbox_target_generation" ON "lv_moderation_outbox"("target_public_id","visibility_version");
CREATE UNIQUE INDEX "idx_moderator_grants_moderator_grants_actor_role_locale_unique" ON "lv_moderator_grants"("user_id","role","locale");
CREATE INDEX "idx_moderator_grants_moderator_grants_changed_by_user_id_foreign" ON "lv_moderator_grants"("changed_by_user_id");
CREATE INDEX "idx_moderator_grants_moderator_grants_granted_by_user_id_foreign" ON "lv_moderator_grants"("granted_by_user_id");
CREATE INDEX "idx_moderator_grants_moderator_grants_lookup" ON "lv_moderator_grants"("locale","role","is_active","user_id");
CREATE UNIQUE INDEX "idx_moderator_mfas_moderator_mfas_user_id_unique" ON "lv_moderator_mfas"("user_id");
CREATE UNIQUE INDEX "idx_moderator_recovery_codes_moderator_recovery_codes_code_hash_unique" ON "lv_moderator_recovery_codes"("code_hash");
CREATE INDEX "idx_moderator_recovery_codes_moderator_recovery_codes_user_id_used_at_index" ON "lv_moderator_recovery_codes"("user_id","used_at");
CREATE UNIQUE INDEX "idx_participation_idempotencies_participation_idempotencies_idempotency_hash_unique" ON "lv_participation_idempotencies"("idempotency_hash");
CREATE INDEX "idx_participation_outbox_participation_outbox_confession_id_foreign" ON "lv_participation_outbox"("confession_id");
CREATE UNIQUE INDEX "idx_participation_outbox_participation_outbox_event_key_unique" ON "lv_participation_outbox"("event_key");
CREATE INDEX "idx_participation_outbox_participation_outbox_pending" ON "lv_participation_outbox"("dispatched_at","occurred_at");
CREATE INDEX "idx_report_groups_report_groups_resolved_by_user_id_foreign" ON "lv_report_groups"("resolved_by_user_id");
CREATE INDEX "idx_report_groups_report_groups_staff_assignee_id_status_index" ON "lv_report_groups"("staff_assignee_id","status");
CREATE INDEX "idx_report_groups_report_groups_status_priority_review_started_at_index" ON "lv_report_groups"("status","priority","review_started_at");
CREATE INDEX "idx_report_groups_report_parent_status" ON "lv_report_groups"("confession_id","status");
CREATE INDEX "idx_report_groups_report_queue_priority" ON "lv_report_groups"("status","priority","created_at");
CREATE UNIQUE INDEX "idx_report_groups_report_target_channel_unique" ON "lv_report_groups"("target_type","target_id","channel");
CREATE UNIQUE INDEX "idx_report_submissions_reporter_fact_once_per_group" ON "lv_report_submissions"("report_group_id","reporter_hash","payload_fingerprint");
CREATE UNIQUE INDEX "idx_report_submissions_report_submissions_idempotency_hash_unique" ON "lv_report_submissions"("idempotency_hash");
CREATE INDEX "idx_report_submissions_report_submission_group_time" ON "lv_report_submissions"("report_group_id","created_at");
CREATE INDEX "idx_search_evidence_evidence_filter" ON "lv_search_evidence"("site_key","engine","signal","observed_at");
CREATE INDEX "idx_search_evidence_evidence_recent" ON "lv_search_evidence"("site_key","observed_at","id");
CREATE INDEX "idx_search_evidence_evidence_version" ON "lv_search_evidence"("confession_id","visibility_version","public_revision_id","engine","observed_at");
CREATE UNIQUE INDEX "idx_search_evidence_search_evidence_fingerprint_unique" ON "lv_search_evidence"("fingerprint");
CREATE INDEX "idx_search_url_checks_search_url_checks_site_key_checked_at_index" ON "lv_search_url_checks"("site_key","checked_at");
CREATE INDEX "idx_sessions_sessions_last_activity_index" ON "lv_sessions"("last_activity");
CREATE INDEX "idx_sessions_sessions_user_id_index" ON "lv_sessions"("user_id");
CREATE INDEX "idx_site_integration_settings_site_integration_settings_updated_by_user_id_foreign" ON "lv_site_integration_settings"("updated_by_user_id");
CREATE UNIQUE INDEX "idx_users_users_email_unique" ON "lv_users"("email");
CREATE INDEX "idx_user_notifications_user_notification_email_pending" ON "lv_user_notifications"("email_sent_at","email_skipped_at","email_claimed_at","created_at");
CREATE INDEX "idx_user_notifications_user_notification_email_retry" ON "lv_user_notifications"("email_failed_at","email_next_attempt_at");
CREATE UNIQUE INDEX "idx_user_notifications_user_notification_event_once" ON "lv_user_notifications"("user_id","event_key");
CREATE INDEX "idx_user_notifications_user_notification_inbox" ON "lv_user_notifications"("user_id","in_app","created_at");
