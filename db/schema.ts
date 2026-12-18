import { sqliteTable, text, integer, real, primaryKey, uniqueIndex, index } from 'drizzle-orm/sqlite-core';
import {sql} from 'drizzle-orm';

export const reviewGrants = sqliteTable('review_grants', {
  uid: text('uid').notNull(),
  day: integer('day').notNull(),
  recordKey: text('record_key').notNull(),
  createdAt: integer('created_at').notNull(),
}, table => [primaryKey({ columns: [table.uid, table.day, table.recordKey] })]);

export const brigadeRooms = sqliteTable('brigade_rooms', {
  code: text('code').primaryKey(), hostUid: text('host_uid').notNull(), config: text('config').notNull(), status: text('status').notNull(),
  createdAt: integer('created_at').notNull(), updatedAt: integer('updated_at').notNull(), snapshot: text('snapshot'), version: integer('version').notNull().default(0), ack: integer('ack').notNull().default(0),
}, table => [index('brigade_rooms_active_owner_time').on(table.hostUid,table.updatedAt).where(sql`${table.status} != 'finished'`)]);
export const brigadeMembers = sqliteTable('brigade_members', {
  room: text('room').notNull(), uid: text('uid').notNull(), side: text('side').notNull(), sector: integer('sector').notNull(), nickname: text('nickname').notNull(), seen: integer('seen').notNull(),
}, table => [primaryKey({columns:[table.room,table.uid]}), uniqueIndex('brigade_seat_unique').on(table.room,table.side,table.sector)]);
// Retain the chosen side even after leaving a seat: rejoining must not reveal the opposing lobby.
export const brigadeSides = sqliteTable('brigade_sides', {
  room:text('room').notNull(), uid:text('uid').notNull(), side:text('side').notNull(),
}, table => [primaryKey({columns:[table.room,table.uid]})]);
export const brigadeCommands = sqliteTable('brigade_commands', {
  id: integer('id').primaryKey({autoIncrement:true}), room: text('room').notNull(), uid: text('uid').notNull(), side:text('side').notNull(), sector:integer('sector').notNull(), payload:text('payload').notNull(), requestId:text('request_id').notNull(),
}, table => [uniqueIndex('brigade_request_unique').on(table.room,table.uid,table.requestId), index('brigade_commands_room_id').on(table.room,table.id)]);

export const brigadeBriefings = sqliteTable('brigade_briefings', {uid:text('uid').primaryKey(), payload:text('payload').notNull(), version:integer('version').notNull().default(1), updatedAt:integer('updated_at').notNull()});

export const brigadeReports = sqliteTable('brigade_reports', {
  uid:text('uid').notNull(), id:text('id').notNull(), payload:text('payload').notNull(),
  notes:text('notes').notNull().default('[]'), updatedAt:integer('updated_at').notNull(),
}, t=>[primaryKey({columns:[t.uid,t.id]}),index('brigade_reports_owner_time').on(t.uid,t.updatedAt)]);
export const brigadeAdvisorUsage = sqliteTable('brigade_advisor_usage', {
  uid:text('uid').notNull(), day:integer('day').notNull(), count:integer('count').notNull().default(0),
  lastAt:integer('last_at').notNull(),
},t=>[primaryKey({columns:[t.uid,t.day]})]);

export const enemyProfiles = sqliteTable('enemy_profiles', {uid:text('uid').primaryKey(),payload:text('payload').notNull(),version:integer('version').notNull().default(1),updatedAt:integer('updated_at').notNull()});

export const messengerSessions = sqliteTable('messenger_sessions', {
 uid:text('uid').notNull(), id:text('id').notNull(), thread:text('thread').notNull(),
 title:text('title').notNull(), createdAt:integer('created_at').notNull(), updatedAt:integer('updated_at').notNull(),
},t=>[primaryKey({columns:[t.uid,t.id]}),index('messenger_sessions_owner_thread_time').on(t.uid,t.thread,t.updatedAt,t.id)]);
export const messengerMessages = sqliteTable('messenger_messages', {
 seq:integer('seq').primaryKey({autoIncrement:true}), uid:text('uid').notNull(), session:text('session').notNull(),
 id:text('id').notNull(), payload:text('payload').notNull(), search:text('search').notNull(),
},t=>[uniqueIndex('messenger_message_owner_id').on(t.uid,t.id),index('messenger_message_session_seq').on(t.uid,t.session,t.seq)]);
export const enemyBattleReports = sqliteTable('enemy_battle_reports', {
 uid:text('uid').notNull(),id:text('id').notNull(),payload:text('payload').notNull(),finishedAt:integer('finished_at').notNull(),
},t=>[primaryKey({columns:[t.uid,t.id]}),index('enemy_battle_reports_owner_time').on(t.uid,t.finishedAt)]);

export const commanderExperience = sqliteTable('commander_experience', {
 uid:text('uid').notNull(),mode:text('mode').notNull(),id:text('id').notNull(),payload:text('payload').notNull(),finishedAt:integer('finished_at').notNull(),
},t=>[primaryKey({columns:[t.uid,t.mode,t.id]}),index('commander_experience_owner_mode_time').on(t.uid,t.mode,t.finishedAt)]);

export const aiDailyBudget = sqliteTable('ai_daily_budget', {
 day:integer('day').primaryKey(),reserved:integer('reserved').notNull().default(0),spent:integer('spent').notNull().default(0),
 requests:integer('requests').notNull().default(0),inputTokens:integer('input_tokens').notNull().default(0),outputTokens:integer('output_tokens').notNull().default(0),
});

export const aiAccountDailyBudget = sqliteTable('ai_account_daily_budget', {
 uid:text('uid').notNull(),day:integer('day').notNull(),reserved:integer('reserved').notNull().default(0),spent:integer('spent').notNull().default(0),
 requests:integer('requests').notNull().default(0),inputTokens:integer('input_tokens').notNull().default(0),outputTokens:integer('output_tokens').notNull().default(0),
},t=>[primaryKey({columns:[t.uid,t.day]})]);

export const aiBudgetReservations = sqliteTable('ai_budget_reservations', {
 id:text('id').primaryKey(),uid:text('uid').notNull(),day:integer('day').notNull(),amount:integer('amount').notNull(),status:text('status').notNull(),spent:integer('spent').notNull().default(0),
 trialId:text('trial_id'),quantumId:text('quantum_id'),model:text('model'),task:text('task'),inputPrice:real('input_price'),outputPrice:real('output_price'),
 createdAt:integer('created_at').notNull().default(0),settledAt:integer('settled_at'),inputTokens:integer('input_tokens').notNull().default(0),outputTokens:integer('output_tokens').notNull().default(0),providerResponseId:text('provider_response_id'),chargeKind:text('charge_kind'),
},t=>[index('ai_budget_reservations_account_day').on(t.uid,t.day),index('ai_budget_reservations_trial').on(t.trialId,t.quantumId)]);

export const messengerTurns = sqliteTable('messenger_turns', {
 uid:text('uid').notNull(), id:text('id').notNull(), session:text('session').notNull(), thread:text('thread').notNull(),
 state:text('state').notNull(), draft:text('draft').notNull().default('[]'), result:text('result'), error:text('error'), updatedAt:integer('updated_at').notNull(),intentHash:text('intent_hash'),
},t=>[primaryKey({columns:[t.uid,t.id]}),index('messenger_turn_owner_thread_time').on(t.uid,t.thread,t.updatedAt)]);

// Public registry contains game names and counters only; Firebase profiles stay private.
export const playerRegistry = sqliteTable('player_registry', {
 uid:text('uid').primaryKey(),displayName:text('display_name').notNull().default(''),updatedAt:integer('updated_at').notNull(),
 onlineSyncedAt:integer('online_synced_at'),trainingSyncedAt:integer('training_synced_at'),
});
export const playerRegistryBattles = sqliteTable('player_registry_battles', {
 uid:text('uid').notNull(),mode:text('mode').notNull(),id:text('id').notNull(),outcome:text('outcome').notNull(),finishedAt:integer('finished_at').notNull(),
 ownLosses:integer('own_losses'),enemyLosses:integer('enemy_losses'),artilleryMeasured:integer('artillery_measured').notNull().default(0),
 artilleryShots:integer('artillery_shots'),artilleryCasualties:integer('artillery_casualties'),enemyGunsNeutralized:integer('enemy_guns_neutralized'),
 sourcePriority:integer('source_priority').notNull(),sourceKind:text('source_kind').notNull().default('legacy_unverified'),verification:text('verification').notNull().default('unverified'),
},t=>[primaryKey({columns:[t.uid,t.mode,t.id]}),index('player_registry_mode_owner').on(t.mode,t.uid)]);
export const playerRegistryLegacy = sqliteTable('player_registry_legacy', {
 uid:text('uid').primaryKey(),battles:integer('battles').notNull(),victories:integer('victories').notNull(),defeats:integer('defeats').notNull(),
 draws:integer('draws').notNull(),ownLosses:integer('own_losses').notNull(),enemyLosses:integer('enemy_losses').notNull(),
});
export const playerRegistryImports = sqliteTable('player_registry_imports', {
 source:text('source').primaryKey(),cursor:integer('cursor').notNull().default(0),
});

export const reportProjectionOutbox=sqliteTable('report_projection_outbox',{
 uid:text('uid').notNull(),kind:text('kind').notNull(),reportId:text('report_id').notNull(),consumer:text('consumer').notNull(),sourceHash:text('source_hash').notNull(),
 state:text('state').notNull().default('pending'),attempts:integer('attempts').notNull().default(0),nextAttemptAt:integer('next_attempt_at').notNull().default(0),
 leaseUntil:integer('lease_until').notNull().default(0),leaseToken:text('lease_token'),updatedAt:integer('updated_at').notNull(),errorCode:text('error_code'),
},t=>[primaryKey({columns:[t.uid,t.kind,t.reportId,t.consumer]}),index('report_projection_pending').on(t.uid,t.state,t.nextAttemptAt,t.leaseUntil)]);
export const messengerReadReceipts=sqliteTable('messenger_read_receipts',{
 uid:text('uid').notNull(),thread:text('thread').notNull(),at:integer('at').notNull(),messageId:text('message_id').notNull(),
},t=>[primaryKey({columns:[t.uid,t.thread]})]);

export const serviceInvestigations = sqliteTable('service_investigations', {
 uid:text('uid').notNull(),id:text('id').notNull(),battleId:text('battle_id').notNull(),mode:text('mode').notNull(),
 payload:text('payload').notNull(),version:integer('version').notNull().default(1),updatedAt:integer('updated_at').notNull(),
},t=>[primaryKey({columns:[t.uid,t.id]}),index('service_investigations_owner_time').on(t.uid,t.updatedAt)]);

export const serviceInvestigationSync = sqliteTable('service_investigation_sync', {
 uid:text('uid').primaryKey(),cursorAt:integer('cursor_at'),cursorId:text('cursor_id'),cursorMode:text('cursor_mode'),
 complete:integer('complete').notNull().default(0),
});

export const academyAccounts = sqliteTable('academy_accounts', {uid:text('uid').primaryKey(),payload:text('payload').notNull(),version:integer('version').notNull().default(1),updatedAt:integer('updated_at').notNull()});

export const academyHistory = sqliteTable('academy_history', {
 seq:integer('seq').primaryKey({autoIncrement:true}),uid:text('uid').notNull(),kind:text('kind').notNull(),id:text('id').notNull(),
 payload:text('payload').notNull(),createdAt:integer('created_at').notNull(),archivedAt:integer('archived_at').notNull(),
},t=>[uniqueIndex('academy_history_owner_item').on(t.uid,t.kind,t.id),index('academy_history_owner_page').on(t.uid,t.seq),index('academy_history_owner_kind_page').on(t.uid,t.kind,t.seq)]);

export const developmentTasks = sqliteTable('development_tasks', {
 uid:text('uid').notNull(),id:text('id').notNull(),revision:integer('revision').notNull().default(1),
 status:text('status').notNull(),commander:text('commander').notNull(),sourceInstitution:text('source_institution').notNull(),
 updatedAt:integer('updated_at').notNull(),payload:text('payload').notNull(),
},t=>[primaryKey({columns:[t.uid,t.id]}),index('development_tasks_owner_status_time').on(t.uid,t.status,t.updatedAt)]);
export const developmentAttempts = sqliteTable('development_attempts', {
 uid:text('uid').notNull(),taskId:text('task_id').notNull(),id:text('id').notNull(),revision:integer('revision').notNull().default(1),
 updatedAt:integer('updated_at').notNull(),payload:text('payload').notNull(),
},t=>[primaryKey({columns:[t.uid,t.id]}),index('development_attempts_owner_task').on(t.uid,t.taskId)]);
export const institutionalEvents = sqliteTable('institutional_events', {
 seq:integer('seq').primaryKey({autoIncrement:true}),uid:text('uid').notNull(),id:text('id').notNull(),taskId:text('task_id').notNull(),
 eventType:text('event_type').notNull(),at:integer('at').notNull(),payload:text('payload').notNull(),
},t=>[uniqueIndex('institutional_events_owner_id').on(t.uid,t.id),index('institutional_events_owner_seq').on(t.uid,t.seq)]);

export const tacticalCandidates = sqliteTable('tactical_candidates', {
 uid:text('uid').notNull(),id:text('id').notNull(),commander:text('commander').notNull(),mode:text('mode').notNull(),
 mapId:text('map_id').notNull(),status:text('status').notNull(),revision:integer('revision').notNull().default(1),
 leaseUntil:integer('lease_until').notNull().default(0),leaseToken:text('lease_token'),
 createdAt:integer('created_at').notNull(),updatedAt:integer('updated_at').notNull(),payload:text('payload').notNull(),
},t=>[primaryKey({columns:[t.uid,t.id]}),index('tactical_candidates_owner_status_time').on(t.uid,t.status,t.updatedAt)]);

export const tacticalObservations = sqliteTable('tactical_observations', {
 uid:text('uid').notNull(),id:text('id').notNull(),candidateId:text('candidate_id').notNull(),reportId:text('report_id').notNull(),
 commander:text('commander').notNull(),mode:text('mode').notNull(),createdAt:integer('created_at').notNull(),payload:text('payload').notNull(),
},t=>[primaryKey({columns:[t.uid,t.id]}),index('tactical_observations_owner_candidate').on(t.uid,t.candidateId)]);
export const tacticalRechecks = sqliteTable('tactical_rechecks', {
 uid:text('uid').notNull(),id:text('id').notNull(),candidateId:text('candidate_id').notNull(),commander:text('commander').notNull(),mode:text('mode').notNull(),
 mapId:text('map_id').notNull(),status:text('status').notNull(),revision:integer('revision').notNull().default(1),
 leaseUntil:integer('lease_until').notNull().default(0),leaseToken:text('lease_token'),
 createdAt:integer('created_at').notNull(),updatedAt:integer('updated_at').notNull(),payload:text('payload').notNull(),
},t=>[primaryKey({columns:[t.uid,t.id]}),index('tactical_rechecks_owner_status_time').on(t.uid,t.status,t.updatedAt)]);

// Checkpoints for the Academy's account-owned championship replay reader.
export const championshipWatch = sqliteTable('championship_watch', {
 uid:text('uid').notNull(), id:text('id').notNull(), finishedAt:integer('finished_at').notNull(),
 revision:integer('revision').notNull().default(0), state:text('state').notNull(), retryAt:integer('retry_at').notNull().default(0),
 source:text('source').notNull(), progress:text('progress').notNull()
},t=>[primaryKey({columns:[t.uid,t.id]}),index('championship_watch_pending').on(t.uid,t.state,t.retryAt,t.finishedAt)]);

// A chapter restart creates a new generation. Prior mission receipts remain available.
export const campaignCareerEntries = sqliteTable('campaign_career_entries', {
 seq:integer('seq').primaryKey({autoIncrement:true}), uid:text('uid').notNull(), chapter:text('chapter').notNull(),
 generation:text('generation').notNull(), item:text('item').notNull(), evidence:text('evidence').notNull(), at:integer('at').notNull(),
}, t=>[uniqueIndex('campaign_career_identity').on(t.uid,t.chapter,t.generation,t.item),
 index('campaign_career_latest_reset').on(t.uid,t.chapter,t.item,t.seq)]);

export const workshopRooms = sqliteTable('workshop_rooms', {
  code:text('code').primaryKey(),owner:text('owner').notNull(),requestId:text('request_id').notNull(),guest:text('guest'),
  created:integer('created').notNull(),status:text('status').notNull(),hostName:text('host_name').notNull(),guestName:text('guest_name'),
  hostSeen:integer('host_seen').notNull(),guestSeen:integer('guest_seen').notNull().default(0),
  mapName:text('map_name').notNull(),config:text('config').notNull(),recipe:text('recipe'),artPath:text('art_path'),
  checkpoint:text('checkpoint'),checkpointTick:integer('checkpoint_tick').notNull().default(-1),result:text('result'),
},t=>[uniqueIndex('workshop_rooms_request').on(t.owner,t.requestId),index('workshop_rooms_waiting').on(t.status,t.hostSeen)]);
export const workshopRoomMoves = sqliteTable('workshop_room_moves', {
  id:integer('id').primaryKey({autoIncrement:true}),code:text('code').notNull().references(()=>workshopRooms.code,{onDelete:'cascade'}),
  seq:integer('seq').notNull(),move:text('move').notNull(),
},t=>[uniqueIndex('workshop_room_moves_seq').on(t.code,t.seq)]);

export const tacticalMapPublications = sqliteTable('tactical_map_publications', {
  uid:text('uid').notNull(), mapId:text('map_id').notNull(), name:text('name').notNull(), recipe:text('recipe').notNull(),
}, t=>[primaryKey({columns:[t.uid,t.mapId]})]);

export const workshopProjectRevisions = sqliteTable('workshop_project_revisions', {
  uid:text('uid').notNull(), id:text('id').notNull(), revision:integer('revision').notNull(),
  requestId:text('request_id').notNull(), name:text('name').notNull(), updatedAt:integer('updated_at').notNull(),
  sha256:text('sha256').notNull(), objectKey:text('object_key').notNull(),
},t=>[primaryKey({columns:[t.uid,t.id,t.revision]}),uniqueIndex('workshop_project_request').on(t.uid,t.id,t.requestId)]);

export const multiplayerAdmissionSessions=sqliteTable('multiplayer_admission_sessions',{
  seq:integer('seq').primaryKey({autoIncrement:true}),sessionId:text('session_id').notNull().unique(),uid:text('uid').notNull(),
  queuedAt:integer('queued_at').notNull(),expiresAt:integer('expires_at').notNull(),admittedUntil:integer('admitted_until').notNull().default(0),
},t=>[index('multiplayer_admission_active').on(t.admittedUntil),index('multiplayer_admission_owner').on(t.uid,t.expiresAt)]);

export const backgroundWorkSlots=sqliteTable('background_work_slots',{
  kind:text('kind').notNull(),uid:text('uid').notNull(),queuedAt:integer('queued_at').notNull(),lastSeen:integer('last_seen').notNull(),
  leaseUntil:integer('lease_until').notNull().default(0),token:text('token').notNull().default(''),
},t=>[primaryKey({columns:[t.kind,t.uid]}),index('background_work_slots_active').on(t.kind,t.leaseUntil),index('background_work_slots_waiting').on(t.kind,t.queuedAt,t.uid)]);

// Presentation preference; independent from battle/profile versions.
export const playerLanguagePreferences=sqliteTable('player_language_preferences',{
 uid:text('uid').primaryKey(),locale:text('locale').notNull(),updatedAt:integer('updated_at').notNull(),
});

export const institutionSchedulerTrials=sqliteTable('institution_scheduler_trials',{
 id:text('id').primaryKey(),uid:text('uid').notNull(),startedAt:integer('started_at').notNull(),expiresAt:integer('expires_at').notNull(),
 capMicrousd:integer('cap_microusd').notNull(),reserved:integer('reserved').notNull().default(0),spent:integer('spent').notNull().default(0),status:text('status').notNull(),
},t=>[index('institution_scheduler_trials_owner').on(t.uid,t.expiresAt)]);

export const tacticalCoachingContinuations=sqliteTable('tactical_coaching_continuations',{
 uid:text('uid').notNull(),id:text('id').notNull(),payload:text('payload').notNull(),updatedAt:integer('updated_at').notNull(),
},t=>[primaryKey({columns:[t.uid,t.id]})]);

export const institutionSchedulerQuanta=sqliteTable('institution_scheduler_quanta',{
 id:text('id').primaryKey(),trialId:text('trial_id').notNull().references(()=>institutionSchedulerTrials.id),uid:text('uid').notNull(),slot:integer('slot').notNull(),sequence:integer('sequence').notNull(),deliveryKey:text('delivery_key').notNull(),
 startedAt:integer('started_at').notNull(),finishedAt:integer('finished_at'),leaseUntil:integer('lease_until').notNull(),token:text('token').notNull(),status:text('status').notNull(),reason:text('reason'),beforeJson:text('before_json'),afterJson:text('after_json'),
},t=>[uniqueIndex('institution_scheduler_quantum_slot').on(t.trialId,t.slot,t.sequence),uniqueIndex('institution_scheduler_quantum_delivery').on(t.trialId,t.deliveryKey),index('institution_scheduler_quantum_owner').on(t.uid,t.status,t.leaseUntil)]);

// Server re-simulation verdicts for online battles (migration 0033).
export const battleVerdicts=sqliteTable('battle_verdicts',{
 roomCode:text('room_code').primaryKey(),status:text('status').notNull(),seed:integer('seed').notNull(),mapId:text('map_id').notNull(),rulesVersion:text('rules_version').notNull(),
 hostSide:text('host_side').notNull(),blueUid:text('blue_uid').notNull(),redUid:text('red_uid').notNull(),winner:text('winner'),reason:text('reason'),endTick:integer('end_tick'),stateHash:text('state_hash'),
 blueOrders:integer('blue_orders').notNull().default(0),redOrders:integer('red_orders').notNull().default(0),claimedWinner:text('claimed_winner'),claimedReason:text('claimed_reason'),claimedTick:integer('claimed_tick'),claimedAt:integer('claimed_at'),
 detail:text('detail'),hostHashMatch:integer('host_hash_match'),frozen:text('frozen').notNull(),checkpoint:text('checkpoint'),leaseUntil:integer('lease_until').notNull().default(0),leaseToken:text('lease_token').notNull().default(''),
 attempts:integer('attempts').notNull().default(0),portions:integer('portions').notNull().default(0),steps:integer('steps').notNull().default(0),computeMs:integer('compute_ms').notNull().default(0),
 submittedBy:text('submitted_by').notNull(),queuedAt:integer('queued_at').notNull(),startedAt:integer('started_at'),finishedAt:integer('finished_at'),deadlineAt:integer('deadline_at').notNull(),
},t=>[index('battle_verdicts_queue').on(t.status,t.queuedAt),index('battle_verdicts_finished').on(t.finishedAt),index('battle_verdicts_blue').on(t.blueUid),index('battle_verdicts_red').on(t.redUid)]);
// Elo league (academy rules 12): one row per commander version and rules version.
// Frozen rows are ladder/archive anchors; 'player' moves only on real battles.
export const commanderRating=sqliteTable('commander_rating',{
 uid:text('uid').notNull(),commander:text('commander').notNull(),version:integer('version').notNull(),rulesVersion:text('rules_version').notNull(),
 rating:real('rating').notNull().default(1500),played:integer('played').notNull().default(0),frozen:integer('frozen').notNull().default(0),updatedAt:integer('updated_at').notNull(),
},t=>[primaryKey({columns:[t.uid,t.commander,t.version,t.rulesVersion]}),index('commander_rating_board').on(t.uid,t.rulesVersion,t.rating)]);
// The Academy's shared school of AI commander lessons (0035_ai_school).
export const aiSchool=sqliteTable('ai_school',{uid:text('uid').primaryKey(),version:integer('version').notNull(),payload:text('payload').notNull(),updatedAt:integer('updated_at').notNull()});
export const aiSchoolRevisions=sqliteTable('ai_school_revisions',{uid:text('uid').notNull(),revision:integer('revision').notNull(),payload:text('payload').notNull(),createdAt:integer('created_at').notNull()},t=>[primaryKey({columns:[t.uid,t.revision]})]);
export const aiSchoolEvidence=sqliteTable('ai_school_evidence',{uid:text('uid').notNull(),battleId:text('battle_id').notNull(),source:text('source').notNull(),commander:text('commander').notNull(),day:integer('day').notNull(),marks:text('marks').notNull(),createdAt:integer('created_at').notNull()},t=>[primaryKey({columns:[t.uid,t.battleId]}),index('ai_school_evidence_day').on(t.uid,t.source,t.day)]);
