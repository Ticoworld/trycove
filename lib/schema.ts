import {pgTable,text,timestamp,serial,integer,index,uniqueIndex,boolean,uuid,primaryKey,date,jsonb} from 'drizzle-orm/pg-core';
export const trialAccountOwners=pgTable('trial_account_owners',{
 sessionId:text('session_id').primaryKey().references(()=>guidedTrialSessions.id,{onDelete:'cascade'}),
 userId:uuid('user_id').notNull(),
});
export const quotaCellApprovals=pgTable('quota_cell_approvals',{
 sessionId:text('session_id').notNull().references(()=>guidedTrialSessions.id,{onDelete:'cascade'}),
 kind:text('kind',{enum:['connect','payment']}).notNull(),
 state:text('state',{enum:['pending','approved','rejected']}).notNull().default('pending'),
 unsignedTransaction:text('unsigned_transaction'),
 hash:text('hash'),
 confirmedAt:timestamp('confirmed_at',{withTimezone:true}),
},t=>[primaryKey({columns:[t.sessionId,t.kind]})]);
export const preparedResources=pgTable('prepared_resources',{id:text('id').primaryKey(),packId:text('pack_id').notNull(),packVersion:integer('pack_version').notNull(),label:text('label').notNull(),kind:text('kind').notNull(),launchUrl:text('launch_url').notNull(),enabled:boolean('enabled').notNull().default(true),providerReady:boolean('provider_ready').notNull().default(false),retired:boolean('retired').notNull().default(false),assignedSessionId:text('assigned_session_id'),expiresAt:timestamp('expires_at',{withTimezone:true}),admittedAt:timestamp('admitted_at',{withTimezone:true})});
export const managedQuotaCellWallets=pgTable('managed_quota_cell_wallets',{
 resourceId:text('resource_id').primaryKey().references(()=>preparedResources.id),pocket:text('pocket').unique(),
 recipient:text('recipient'),delegateAddress:text('delegate_address').notNull().unique(),sealedKey:text('sealed_key').notNull(),
 createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
 recoveredAt:timestamp('recovered_at',{withTimezone:true}),
});
export const temporaryWalletRequests=pgTable('temporary_wallet_requests',{id:uuid('id').primaryKey(),resourceId:text('resource_id').notNull().references(()=>preparedResources.id),sessionId:text('session_id').notNull().references(()=>guidedTrialSessions.id),requestKey:text('request_key').notNull().unique(),transactionDigest:text('transaction_digest').notNull(),state:text('state').notNull().default('signing'),signedTransaction:text('signed_transaction'),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),completedAt:timestamp('completed_at',{withTimezone:true})},t=>[uniqueIndex('temporary_wallet_requests_session_unique').on(t.sessionId)]);
export const recoverableTrialWallets=pgTable('recoverable_trial_wallets',{
  resourceId:text('resource_id').primaryKey().references(()=>preparedResources.id),
  sessionId:text('session_id').notNull().unique().references(()=>guidedTrialSessions.id),
  sealedKey:text('sealed_key').notNull(),
  retiredAt:timestamp('retired_at',{withTimezone:true}),
  signedSweep:text('signed_sweep'),
  recoveredAt:timestamp('recovered_at',{withTimezone:true}),
  transactionPolicy:text('transaction_policy',{enum:['transfer','crowdcell-create']}).notNull().default('transfer'),
  campaignAccounting:jsonb('campaign_accounting').$type<{
    campaignTx:string;committedShannons:string;creationFeeShannons:string;
    retainedShannons:string;recoveredShannons:string;recoveryFeeShannons:string;
  }>(),
});
export const trialWalletRecoveryHealth=pgTable('trial_wallet_recovery_health',{
  poolId:uuid('pool_id').primaryKey().references(()=>pudgePools.id),
  checkedAt:timestamp('checked_at',{withTimezone:true}).notNull(),
});
export const trialResourceClaimLimits=pgTable('trial_resource_claim_limits',{bucketKey:text('bucket_key').primaryKey(),windowStartedAt:timestamp('window_started_at',{withTimezone:true}).notNull(),attempts:integer('attempts').notNull()},t=>[index('trial_resource_claim_limits_window_idx').on(t.windowStartedAt)]);
export const playgroundHandoffs=pgTable('playground_handoffs',{digest:text('digest').primaryKey(),resourceId:text('resource_id').notNull(),sessionId:text('session_id').notNull(),applicationOrigin:text('application_origin').notNull(),applicationId:text('application_id').notNull().default('legacy'),expiresAt:timestamp('expires_at',{withTimezone:true}).notNull(),consumedAt:timestamp('consumed_at',{withTimezone:true})});
export const projects=pgTable('projects',{id:text('id').primaryKey(),name:text('name').notNull(),description:text('description').notNull(),website:text('website'),repository:text('repository'),sourceUrl:text('source_url').notNull(),revision:text('revision').notNull(),observedAt:timestamp('observed_at',{withTimezone:true}).notNull(),registryState:text('registry_state',{enum:['draft','published']}),moderationHidden:boolean('moderation_hidden').notNull().default(false)});
export const projectRepositories=pgTable('project_repositories',{id:text('id').primaryKey(),projectId:text('project_id').notNull().references(()=>projects.id),repository:text('repository').notNull(),role:text('role').notNull(),sourceUrl:text('source_url').notNull(),revision:text('revision').notNull(),verification:text('verification').notNull(),observedAt:timestamp('observed_at',{withTimezone:true}).notNull()});
export const opportunities=pgTable('opportunities',{id:text('id').primaryKey(),projectA:text('project_a').notNull().references(()=>projects.id),projectB:text('project_b').references(()=>projects.id),kind:text('kind').notNull(),problem:text('problem').notNull(),reasoning:text('reasoning').notNull(),requirements:text('requirements').notNull(),experiment:text('experiment').notNull(),status:text('status').notNull()});
export const connectionOperations=pgTable('connection_operations',{opportunityId:text('opportunity_id').primaryKey().references(()=>opportunities.id),nextAction:text('next_action').notNull().default(''),responsibleUserId:uuid('responsible_user_id').references(()=>appUsers.id),dueDate:date('due_date'),watchlist:boolean('watchlist').notNull().default(false),progress:text('progress').notNull().default('open'),publication:text('publication').notNull().default('private'),reviewedBy:uuid('reviewed_by').references(()=>appUsers.id),reviewedAt:timestamp('reviewed_at',{withTimezone:true}),publicTitle:text('public_title'),publicSummary:text('public_summary'),publicSourceUrl:text('public_source_url'),publicKind:text('public_kind')});
export const evidence=pgTable('evidence',{id:serial('id').primaryKey(),opportunityId:text('opportunity_id').notNull().references(()=>opportunities.id),needItemId:text('need_item_id').references(()=>needItems.id,{onDelete:'set null'}),claim:text('claim').notNull(),sourceUrl:text('source_url').notNull(),revision:text('revision'),observedAt:timestamp('observed_at',{withTimezone:true}).notNull(),verification:text('verification').notNull()});
export const trialRuns=pgTable('trial_runs',{id:serial('id').primaryKey(),opportunityId:text('opportunity_id').notNull().references(()=>opportunities.id),result:text('result').notNull(),details:text('details').notNull(),observedAt:timestamp('observed_at',{withTimezone:true}).notNull()});
export const sourceRecords=pgTable('source_records',{id:text('id').primaryKey(),projectId:text('project_id').notNull().references(()=>projects.id),source:text('source').notNull(),sourceUrl:text('source_url').notNull(),revision:text('revision').notNull(),raw:text('raw').notNull(),observedAt:timestamp('observed_at',{withTimezone:true}).notNull()});
export const signals=pgTable('signals',{id:text('id').primaryKey(),projectId:text('project_id').notNull().references(()=>projects.id),kind:text('kind').notNull(),concept:text('concept').notNull(),claim:text('claim').notNull(),sourceUrl:text('source_url').notNull(),revision:text('revision').notNull(),verification:text('verification').notNull(),observedAt:timestamp('observed_at',{withTimezone:true}).notNull()});
export const technicalFootprints=pgTable('technical_footprints',{id:text('id').primaryKey(),projectId:text('project_id').notNull().references(()=>projects.id),repository:text('repository').notNull(),revision:text('revision').notNull(),analyzerVersion:text('analyzer_version').notNull(),scope:text('scope').notNull(),analyzedAt:timestamp('analyzed_at',{withTimezone:true}).notNull(),unknowns:text('unknowns').notNull(),fileCount:integer('file_count').notNull(),status:text('status').notNull()});
export const footprintObservations=pgTable('footprint_observations',{id:text('id').primaryKey(),footprintId:text('footprint_id').notNull().references(()=>technicalFootprints.id),projectId:text('project_id').notNull().references(()=>projects.id),repository:text('repository').notNull(),revision:text('revision').notNull(),path:text('path').notNull(),startLine:integer('start_line').notNull(),endLine:integer('end_line').notNull(),dimension:text('dimension').notNull(),kind:text('kind').notNull(),fact:text('fact').notNull(),evidence:text('evidence').notNull(),verification:text('verification').notNull(),unknowns:text('unknowns').notNull()});
export const signalIntents=pgTable('signal_intents',{id:text('id').primaryKey(),signalId:text('signal_id').references(()=>signals.id,{onDelete:'set null'}),needItemId:text('need_item_id').references(()=>needItems.id,{onDelete:'set null'}),observationId:text('observation_id').references(()=>footprintObservations.id,{onDelete:'set null'}),projectId:text('project_id').notNull().references(()=>projects.id),direction:text('direction').notNull(),intentType:text('intent_type').notNull(),scope:text('scope').notNull(),extractionRule:text('extraction_rule').notNull(),verification:text('verification').notNull(),sourceUrl:text('source_url').notNull(),revision:text('revision').notNull(),observedAt:timestamp('observed_at',{withTimezone:true}).notNull()});
export const intelligenceRuns=pgTable('intelligence_runs',{id:text('id').primaryKey(),createdAt:timestamp('created_at',{withTimezone:true}).notNull(),summary:text('summary').notNull()});
export const intelligenceAssessments=pgTable('intelligence_assessments',{id:text('id').primaryKey(),runId:text('run_id').notNull().references(()=>intelligenceRuns.id),opportunityId:text('opportunity_id').notNull().references(()=>opportunities.id),consumerFootprintId:text('consumer_footprint_id').notNull().references(()=>technicalFootprints.id),providerFootprintId:text('provider_footprint_id').notNull().references(()=>technicalFootprints.id),conclusion:text('conclusion').notNull(),findings:text('findings').notNull(),createdAt:timestamp('created_at',{withTimezone:true}).notNull()});
export const trialEvidenceRecords=pgTable('trial_evidence_records',{id:text('id').primaryKey(),opportunityId:text('opportunity_id').references(()=>opportunities.id),mode:text('mode').notNull(),evidenceLevel:integer('evidence_level').notNull(),result:text('result').notNull(),receiptSha256:text('receipt_sha256').notNull(),receipt:text('receipt').notNull(),createdAt:timestamp('created_at',{withTimezone:true}).notNull()});
export const candidateCapabilities=pgTable('candidate_capabilities',{id:text('id').primaryKey(),opportunityId:text('opportunity_id').notNull().references(()=>opportunities.id,{onDelete:'cascade'}),capabilityKey:text('capability_key').notNull(),capability:text('capability').notNull(),consumerProjectId:text('consumer_project_id').notNull().references(()=>projects.id),providerProjectId:text('provider_project_id').notNull().references(()=>projects.id),lifecycleState:text('lifecycle_state').notNull(),compatibilityState:text('compatibility_state').notNull(),freshness:text('freshness').notNull(),summary:text('summary').notNull(),uncertainty:text('uncertainty').notNull(),nextAction:text('next_action').notNull(),lastVerifiedAt:timestamp('last_verified_at',{withTimezone:true}),createdAt:timestamp('created_at',{withTimezone:true}).notNull(),updatedAt:timestamp('updated_at',{withTimezone:true}).notNull()},t=>[uniqueIndex('candidate_capabilities_opportunity_key').on(t.opportunityId,t.capabilityKey),index('candidate_capabilities_projects_idx').on(t.consumerProjectId,t.providerProjectId),index('candidate_capabilities_lifecycle_idx').on(t.lifecycleState,t.freshness)]);
export const lifecycleVerificationRuns=pgTable('lifecycle_verification_runs',{id:text('id').primaryKey(),capabilityId:text('capability_id').notNull().references(()=>candidateCapabilities.id,{onDelete:'cascade'}),checkedAt:timestamp('checked_at',{withTimezone:true}).notNull(),result:text('result').notNull(),freshness:text('freshness').notNull(),priorLifecycle:text('prior_lifecycle').notNull(),evaluatedLifecycle:text('evaluated_lifecycle').notNull(),method:text('method').notNull(),queries:text('queries').notNull(),conclusion:text('conclusion').notNull(),limitations:text('limitations').notNull(),nextAction:text('next_action').notNull(),sourceCount:integer('source_count').notNull()},t=>[index('lifecycle_verification_runs_capability_idx').on(t.capabilityId,t.checkedAt)]);
export const lifecycleEvidence=pgTable('lifecycle_evidence',{id:text('id').primaryKey(),capabilityId:text('capability_id').notNull().references(()=>candidateCapabilities.id,{onDelete:'cascade'}),verificationRunId:text('verification_run_id').notNull().references(()=>lifecycleVerificationRuns.id,{onDelete:'cascade'}),evidenceType:text('evidence_type').notNull(),sourceUrl:text('source_url').notNull(),revision:text('revision'),path:text('path'),line:integer('line'),publishedAt:timestamp('published_at',{withTimezone:true}),checkedAt:timestamp('checked_at',{withTimezone:true}).notNull(),excerpt:text('excerpt').notNull(),conclusion:text('conclusion').notNull(),verification:text('verification').notNull(),sourceSha256:text('source_sha256').notNull()},t=>[index('lifecycle_evidence_capability_idx').on(t.capabilityId,t.checkedAt),index('lifecycle_evidence_run_idx').on(t.verificationRunId)]);
export const needItems=pgTable('need_items',{id:text('id').primaryKey(),lineageKey:text('lineage_key').notNull(),signalId:text('signal_id').references(()=>signals.id,{onDelete:'set null'}),projectId:text('project_id').notNull().references(()=>projects.id,{onDelete:'cascade'}),sourceUrl:text('source_url').notNull(),revision:text('revision').notNull(),sourceClaim:text('source_claim').notNull(),observedAt:timestamp('observed_at',{withTimezone:true}).notNull(),excerpt:text('excerpt').notNull(),category:text('category').notNull(),stance:text('stance').notNull(),verification:text('verification').notNull(),extractionRule:text('extraction_rule').notNull(),startOffset:integer('start_offset').notNull(),endOffset:integer('end_offset').notNull(),supersededAt:timestamp('superseded_at',{withTimezone:true}),supersededBy:text('superseded_by')},t=>[index('need_items_project_idx').on(t.projectId,t.observedAt),index('need_items_signal_idx').on(t.signalId),index('need_items_category_idx').on(t.category,t.stance),index('need_items_lineage_idx').on(t.lineageKey),index('need_items_current_idx').on(t.projectId,t.supersededAt)]);
export const opportunityQualificationReviews=pgTable('opportunity_qualification_reviews',{id:text('id').primaryKey(),opportunityId:text('opportunity_id').notNull().references(()=>opportunities.id,{onDelete:'restrict'}),inputSnapshotSha256:text('input_snapshot_sha256').notNull(),outcome:text('outcome').notNull(),actionStatus:text('action_status').notNull(),review:text('review').notNull(),createdAt:timestamp('created_at',{withTimezone:true}).notNull()},t=>[uniqueIndex('opportunity_qualification_snapshot_unique').on(t.opportunityId,t.inputSnapshotSha256),index('opportunity_qualification_created_idx').on(t.opportunityId,t.createdAt)]);
export const opportunityPriorWorkReconciliations=pgTable('opportunity_prior_work_reconciliations',{id:text('id').primaryKey(),opportunityId:text('opportunity_id').notNull().references(()=>opportunities.id,{onDelete:'restrict'}),inputSnapshotSha256:text('input_snapshot_sha256').notNull(),actionReadiness:text('action_readiness').notNull(),report:text('report').notNull(),createdAt:timestamp('created_at',{withTimezone:true}).notNull()},t=>[uniqueIndex('opportunity_prior_work_snapshot_unique').on(t.opportunityId,t.inputSnapshotSha256),index('opportunity_prior_work_created_idx').on(t.opportunityId,t.createdAt)]);
export const externalSourceSnapshots=pgTable('external_source_snapshots',{id:text('id').primaryKey(),source:text('source').notNull(),key:text('key').notNull(),requestedUrl:text('requested_url').notNull(),canonicalUrl:text('canonical_url'),sourceRevision:text('source_revision'),etag:text('etag'),contentSha256:text('content_sha256'),status:text('status').notNull(),raw:text('raw'),error:text('error'),checkedAt:timestamp('checked_at',{withTimezone:true}).notNull(),fetchedAt:timestamp('fetched_at',{withTimezone:true})},t=>[index('external_source_snapshots_source_key_idx').on(t.source,t.key,t.checkedAt),index('external_source_snapshots_hash_idx').on(t.contentSha256)]);
export const guidedTrialSessions=pgTable('guided_trial_sessions',{id:text('id').primaryKey(),packId:text('pack_id').notNull(),productId:text('product_id').notNull().references(()=>projects.id,{onDelete:'restrict'}),problemMapSlug:text('problem_map_slug').notNull(),problemMapOpportunityId:text('problem_map_opportunity_id').references(()=>opportunities.id,{onDelete:'restrict'}),definitionVersion:text('definition_version').notNull(),definitionSha256:text('definition_sha256').notNull(),definitionSnapshot:text('definition_snapshot').notNull(),accessTokenSha256:text('access_token_sha256').notNull(),selfReportedAt:timestamp('self_reported_at',{withTimezone:true}).notNull(),startedAt:timestamp('started_at',{withTimezone:true}).notNull(),updatedAt:timestamp('updated_at',{withTimezone:true}).notNull(),completedAt:timestamp('completed_at',{withTimezone:true})},t=>[index('guided_trial_sessions_product_idx').on(t.productId,t.startedAt),index('guided_trial_sessions_pack_idx').on(t.packId,t.startedAt)]);
export const guidedTrialStepEvents=pgTable('guided_trial_step_events',{id:serial('id').primaryKey(),sessionId:text('session_id').notNull().references(()=>guidedTrialSessions.id,{onDelete:'cascade'}),taskId:text('task_id').notNull(),status:text('status').notNull(),note:text('note').notNull().default(''),failureEvidence:text('failure_evidence').notNull().default(''),observedAt:timestamp('observed_at',{withTimezone:true}).notNull()},t=>[index('guided_trial_step_events_session_idx').on(t.sessionId,t.id)]);
export const guidedTrialReceipts=pgTable('guided_trial_receipts',{id:text('id').primaryKey(),sessionId:text('session_id').notNull().references(()=>guidedTrialSessions.id,{onDelete:'cascade'}),version:integer('version').notNull(),receiptSha256:text('receipt_sha256').notNull(),receipt:text('receipt').notNull(),createdAt:timestamp('created_at',{withTimezone:true}).notNull()},t=>[uniqueIndex('guided_trial_receipts_session_version_unique').on(t.sessionId,t.version),index('guided_trial_receipts_session_created_idx').on(t.sessionId,t.createdAt)]);
export const handoffReports=pgTable('handoff_reports',{id:text('id').primaryKey(),kind:text('kind').notNull(),tokenSha256:text('token_sha256').notNull(),shareToken:text('share_token').notNull(),projectId:text('project_id').notNull().references(()=>projects.id,{onDelete:'restrict'}),opportunityId:text('opportunity_id').references(()=>opportunities.id,{onDelete:'restrict'}),sessionId:text('session_id').references(()=>guidedTrialSessions.id,{onDelete:'restrict'}),content:text('content').notNull(),approvedNoteTaskIds:text('approved_note_task_ids').notNull().default('[]'),createdAt:timestamp('created_at',{withTimezone:true}).notNull(),revokedAt:timestamp('revoked_at',{withTimezone:true})},t=>[uniqueIndex('handoff_reports_token_sha256_unique').on(t.tokenSha256),uniqueIndex('handoff_reports_share_token_unique').on(t.shareToken),index('handoff_reports_opportunity_created_idx').on(t.opportunityId,t.createdAt),index('handoff_reports_session_idx').on(t.sessionId)]);
export const followUps=pgTable('follow_ups',{id:serial('id').primaryKey(),opportunityId:text('opportunity_id').references(()=>opportunities.id),kind:text('kind').notNull(),note:text('note').notNull(),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),handoffReportId:text('handoff_report_id').references(()=>handoffReports.id,{onDelete:'restrict'}),sourceUrl:text('source_url'),publicNote:boolean('public_note').notNull().default(false)});

export const trialPacks = pgTable('trial_packs', {
  id: text('id').primaryKey(),
  state: text('state', {enum: ['draft','published','paused','closed']}).notNull(),
  latestVersion: integer('latest_version').notNull(),
  publishedVersion: integer('published_version'),
  moderationHidden: boolean('moderation_hidden').notNull().default(false),
});
export const trialPackVersions = pgTable('trial_pack_versions', {
  packId: text('pack_id').notNull().references(() => trialPacks.id),
  version: integer('version').notNull(),
  definition: text('definition').notNull(),
  createdAt: timestamp('created_at', {withTimezone:true}).notNull().defaultNow(),
}, row => [uniqueIndex('trial_pack_versions_key').on(row.packId, row.version)]);

export const coordinatedTrials = pgTable('coordinated_trials', {
  id:uuid('id').primaryKey(),
  packId:text('pack_id').notNull(),
  packVersion:integer('pack_version').notNull(),
  organizerId:uuid('organizer_id').notNull().references(()=>appUsers.id),
  scenario:text('scenario',{enum:['crowdcell-pledge','paired-check']}).notNull(),
  state:jsonb('state').notNull(),
  createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
});

export const appUsers = pgTable('app_users', {
  id: uuid('id').primaryKey(),
  organizer: boolean('organizer').notNull().default(false),
  createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
});
export const projectMemberships = pgTable('project_memberships', {
  projectId: text('project_id').notNull().references(() => projects.id),
  userId: uuid('user_id').notNull().references(() => appUsers.id),
  role: text('role', {enum: ['owner', 'maintainer']}).notNull(),
}, table => [primaryKey({columns: [table.projectId, table.userId]})]);
export const ownershipClaims = pgTable('ownership_claims', {
  id: uuid('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id),
  userId: uuid('user_id').notNull().references(() => appUsers.id),
  repository: text('repository').notNull(),
  method: text('method', {enum: ['personal', 'organization', 'review']}).notNull(),
  status: text('status', {enum: ['pending', 'approved', 'rejected', 'expired', 'revoked']}).notNull(),
  evidence: text('evidence').notNull(),
  reviewerId: uuid('reviewer_id').references(() => appUsers.id),
  expiresAt: timestamp('expires_at', {withTimezone: true}).notNull(),
  decidedAt: timestamp('decided_at', {withTimezone: true}),
  createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
});
export const authorizationAudit = pgTable('authorization_audit', {
  id: serial('id').primaryKey(),
  actorId: uuid('actor_id').notNull().references(() => appUsers.id),
  projectId: text('project_id').references(() => projects.id),
  action: text('action').notNull(),
  detail: text('detail').notNull(),
  createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
});

export const listingReports = pgTable('listing_reports', {
  id: uuid('id').primaryKey(),
  reporterId: uuid('reporter_id').notNull().references(() => appUsers.id),
  projectId: text('project_id').notNull().references(() => projects.id),
  trialId: text('trial_id').references(() => trialPacks.id),
  reason: text('reason', {enum: ['spam','impersonation','unsafe-link','other']}).notNull(),
  detail: text('detail').notNull(),
  createdAt: timestamp('created_at', {withTimezone:true}).notNull().defaultNow(),
  reviewedAt: timestamp('reviewed_at', {withTimezone:true}),
});

export const pudgePools = pgTable('pudge_pools', {
  id: uuid('id').primaryKey(),
  packId: text('pack_id').notNull(),
  packVersion: integer('pack_version').notNull(),
  address: text('address').notNull(),
  recoveryAddress: text('recovery_address').notNull(),
  budgetCkb: integer('budget_ckb').notNull(),
  allocationCkb: integer('allocation_ckb').notNull(),
  changeReserveCkb: integer('change_reserve_ckb').notNull().default(0),
  hostedExpiresAt: timestamp('hosted_expires_at', {withTimezone:true}),
  hostedRevokedAt: timestamp('hosted_revoked_at', {withTimezone:true}),
  closedAt: timestamp('closed_at', {withTimezone:true}),
  recoveryTx: text('recovery_tx'),
});

export const pudgeAllocations = pgTable('pudge_allocations', {
  sessionId: text('session_id').primaryKey().references(() => guidedTrialSessions.id),
  poolId: uuid('pool_id').notNull().references(() => pudgePools.id),
  testerId: uuid('tester_id').references(() => appUsers.id),
  address: text('address').notNull(),
  amountCkb: integer('amount_ckb').notNull(),
  reservedAt: timestamp('reserved_at', {withTimezone:true}).notNull().defaultNow(),
  state: text('state', {enum:['reserved','paid','cancelled']}).notNull(),
  payoutTx: text('payout_tx'),
  signedPayout: text('signed_payout'),
  returnTx: text('return_tx').unique(),
  returnedShannons: text('returned_shannons'),
  outputIndex: integer('output_index').notNull().default(0),
});

export const projectDeclarations = pgTable('project_declarations', {
  id: uuid('id').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id),
  authorId: uuid('author_id').notNull().references(() => appUsers.id),
  kind: text('kind', {enum: ['testing-need','product-need','capability']}).notNull(),
  content: text('content').notNull(),
  prerequisites: text('prerequisites').notNull().default(''),
  provenance: text('provenance').notNull().default('authenticated-builder'),
  state: text('state', {enum: ['published','withdrawn']}).notNull(),
  moderation: text('moderation', {enum: ['visible','hidden']}).notNull().default('visible'),
  supersedesId: uuid('supersedes_id').unique(),
  createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
});
export const trialParticipations = pgTable('trial_participations', {
  sessionId: text('session_id').primaryKey().references(() => guidedTrialSessions.id),
  userId: uuid('user_id').notNull().references(() => appUsers.id),
  consentedAt: timestamp('consented_at', {withTimezone: true}).notNull().defaultNow(),
});
export const feedbackListingConsents = pgTable('feedback_listing_consents', {
  reportId: text('report_id').primaryKey().references(() => handoffReports.id),
  consentedAt: timestamp('consented_at', {withTimezone: true}).notNull().defaultNow(),
});

export const historicalFeedback = pgTable('historical_feedback', {
  sha256: text('sha256').primaryKey(),
  projectId: text('project_id').notNull().references(() => projects.id),
  exportJson: text('export_json').notNull(),
  importedAt: timestamp('imported_at', {withTimezone: true}).notNull().defaultNow(),
});
