ALTER TABLE projects ADD COLUMN registry_state text CHECK (registry_state IN ('draft','published'));
ALTER TABLE projects ADD COLUMN moderation_hidden boolean NOT NULL DEFAULT false;
ALTER TABLE trial_packs ADD COLUMN moderation_hidden boolean NOT NULL DEFAULT false;

CREATE TABLE listing_reports (
  id uuid PRIMARY KEY,
  reporter_id uuid NOT NULL REFERENCES app_users(id),
  project_id text NOT NULL REFERENCES projects(id),
  trial_id text REFERENCES trial_packs(id),
  reason text NOT NULL CHECK (reason IN ('spam','impersonation','unsafe-link','other')),
  detail text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  UNIQUE NULLS NOT DISTINCT (reporter_id, project_id, trial_id)
);
CREATE INDEX listing_reports_open_idx ON listing_reports (created_at) WHERE reviewed_at IS NULL;
