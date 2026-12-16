CREATE TABLE coordinated_trials (
  id uuid PRIMARY KEY,
  pack_id text NOT NULL,
  pack_version integer NOT NULL,
  organizer_id uuid NOT NULL REFERENCES app_users(id),
  scenario text NOT NULL CHECK (scenario IN ('crowdcell-pledge','paired-check')),
  state jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (pack_id, pack_version) REFERENCES trial_pack_versions(pack_id, version)
);
CREATE INDEX coordinated_trials_organizer_idx ON coordinated_trials(organizer_id, created_at);
