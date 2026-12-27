BEGIN;

CREATE INDEX IF NOT EXISTS "Post_date_idx" ON "Post"("date");
CREATE INDEX IF NOT EXISTS "Post_post_link_idx" ON "Post"("post_link");
CREATE INDEX IF NOT EXISTS "InterviewQuestion_createdAt_idx" ON "InterviewQuestion"("createdAt");
CREATE INDEX IF NOT EXISTS "JobApplication_status_idx" ON "JobApplication"("status");

COMMIT;
