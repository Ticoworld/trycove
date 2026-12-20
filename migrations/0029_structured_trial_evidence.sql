ALTER TABLE guided_trial_step_events
  ADD COLUMN failure_evidence text NOT NULL DEFAULT ''
  CHECK (char_length(failure_evidence) <= 1200);
