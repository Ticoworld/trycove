ALTER TABLE prepared_resources ADD COLUMN admitted_at timestamptz;
UPDATE prepared_resources AS resource
SET admitted_at = COALESCE(
  resource.expires_at - make_interval(mins => (session.definition_snapshot::jsonb #>> '{preparedResource,allocationMinutes}')::integer),
  session.started_at
)
FROM guided_trial_sessions AS session, managed_quota_cell_wallets AS wallet
WHERE wallet.resource_id = resource.id AND session.id = resource.assigned_session_id;
