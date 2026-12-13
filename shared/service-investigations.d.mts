export type ServiceCaseStatus = 'review_open' | 'awaiting_explanation' | 'closed_no_violation' | 'closed_training_required' | 'disciplinary_review' | 'referred_for_review' | 'archived_legacy';
export type ServiceCaseMode = 'battalion' | 'brigade' | 'training';
export interface ServiceInvestigationRule {
  readonly id: string;
  readonly title: string;
  readonly enabled: false;
  readonly activation: 'requires_verified_telemetry';
  readonly realLawReference: {readonly jurisdiction: 'Ukraine'; readonly articles: string; readonly url: string; readonly referenceOnly: true};
  readonly inGameRule: string;
  readonly requiredEvidence: readonly string[];
}
export interface ServiceCaseEvidence {
  orderExecution?: {source:'engine_order_audit';issuedBy:'brigade';orderId:string;commanderId:string;issuedAt:number;acknowledgedAt:number;deadlineAt:number;action:'artillery_relocate'|'reinforce'|'change_task';feasibility:'available'|'blocked'|'unknown';execution:'executed'|'not_executed'|'unknown';coverage:'complete'|'partial';constraints:string[]};
  controllerDecision?: {seconds:number;decision:'move'|'blocked'|'cover';reason:'evacuate_exposed'|'already_moving'|'suppressed'|'redeploying'|'no_observed_route'|'engine_rejected'|'relieve_contact'|'no_available_cover';hp:number;suppressed:boolean;moving:boolean;redeploySeconds:number;candidateCount?:number;attemptedCount?:number;target?:{col:number;row:number}};
  id: string; kind: string; seconds: number | null; endSeconds: number | null;
  entityIds: string[]; eventIds: string[]; description: string; scope: string;
}
export interface ServiceCaseFinding {
  id: string; category: 'causal_hypothesis'; status: 'supported' | 'contradicted' | 'insufficient';
  claim: string; mechanism: string; reason: string; evidenceIds: string[]; counterEvidenceIds: string[];
  missingEvidence: string[]; episodeId: string | null; outcomeLinked: boolean;
  outcomeConfidence?: 'direct' | 'likely' | 'episode';
}
export interface ServiceReviewSubject {
  id: string; kind: 'artillery_loss' | 'repeated_attacks' | 'unused_reserve' | 'command_response';
  title: string; summary: string; action: string; consequence: string; opportunity: string; question: string;
  startSeconds: number; endSeconds: number; evidence: ServiceCaseEvidence[]; checks: string[];
}
export interface ServiceCase {
  difficulty?: 'basic'|'tactical'|'adaptive'|'exam'|null;
  commanderAccount?: ServiceCommanderAccount;
  commanderInquiry?: ServiceCommanderInquiry;
  supplementalReview?: {at:number;inquiryId:string;summary:string;controllerAssessment?:ServiceControllerAssessment};
  workflow?: {stage:'awaiting_player'|'resolved';reviewAfterAt:number;completedAt?:number};
  correctiveTasks?: ServiceCorrectiveTask[];
  revision: 1 | 2; id: string; battleId: string; mode: ServiceCaseMode; status: ServiceCaseStatus;
  title: string; summary: string; openedAt: number; updatedAt: number; mainHypothesisId: string | null;
  subject?: ServiceReviewSubject | null;
  initiator?: 'service' | 'player';
  legacyArchive?: {previousRevision:1;previousStatus:string;archivedAt:number;reason:string};
  findings: ServiceCaseFinding[]; evidence: ServiceCaseEvidence[]; counterEvidenceIds: string[]; exculpatoryEvidenceIds: string[];
  exculpatoryChecks: string[];
  plan: {id: string; title: string; status: 'available' | 'needs_evidence' | 'needs_review' | 'optional'; evidenceIds: string[]; detail: string}[];
  limitations: string[];
  legalAssessment: {qualification: null; automaticSanctions: false; rules: {ruleId: string; status: 'dormant'; missingEvidence: string[]; reason: string}[]};
  explanations: {id: string; at: number; text: string; source: 'player_statement'; verification: 'unverified'}[];
  resolution: {at: number; kind: 'no_violation_established'|'training_required_no_violation_established'|'training_required_order_breach'; factualConclusion?:'order_breach_supported'|'no_violation'|'insufficient_evidence'; reason: string;controllerAssessment?:ServiceControllerAssessment;statementAssessment?:string;reviewedStatements?:ServiceStatementReview[];evidenceIds?:string[];unresolvedChecks?:string[]} | null;
}
export interface ServiceControllerAssessment {summary:string;factualConclusion?:'order_breach_supported'|'no_violation'|'insufficient_evidence';findings:{kind:'evacuation_started'|'evacuation_in_progress'|'command_unavailable'|'observed_route_unavailable'|'command_rejected'|'cover_dispatched'|'cover_unavailable'|'order_breach'|'order_complied'|'order_blocked';claim:string;evidenceIds:string[]}[];unresolved:string[]}
export const SERVICE_CASE_REVISION: 2;
export const SERVICE_CASE_STATUS_LABELS: Readonly<Record<ServiceCaseStatus, string>>;
export const SERVICE_INVESTIGATION_RULES: readonly ServiceInvestigationRule[];
export function buildServiceCase(report: unknown, options?: {id?: string; now?: number; mode?: ServiceCaseMode; subjectId?: string; initiator?: 'service'}): ServiceCase;
export function requestServiceExplanation(serviceCase: ServiceCase, options?: {now?: number}): ServiceCase;
export function addServiceExplanation(serviceCase: ServiceCase, explanation: string, options?: {now?: number}): ServiceCase;
export function closeServiceCaseNoViolation(serviceCase: ServiceCase, options?: {now?: number; reason?: string}): ServiceCase;

export function serviceReviewSubjects(report: unknown): ServiceReviewSubject[];
export function archiveLegacyServiceCase(serviceCase: ServiceCase, options?: {now?: number}): ServiceCase;

export interface ServiceCommanderAccount {
  source:'record_reconstruction'|'archive_and_record';actualStatementAvailable:boolean;
  commanderTarget:{faction:'friendly';officer:number;sector:number;side:'blue'|'red'}|null;
  observations:{evidenceId:string;text:string}[];limitation:string;
  archiveStatus?:'available'|'none'|'unavailable';
  statements?:{id:string;session:string;thread:string;reportId:string;officer:number;speaker?:string;at:number;text:string;source:'commander_archive';verification:'unverified';truncated:boolean}[];
}
export interface ServiceStatementReview {
  id:string;source:'commander_archive'|'player_statement';excerpt:string;truncated:boolean;verification:'unverified';
  assessment:'record_referenced'|'requires_verification';evidenceIds:string[];reason:string;checks:string[];
}
export interface ServiceCorrectiveTask {
  difficulty?: 'basic'|'tactical'|'adaptive'|'exam'|null;
  trainingDifficulty?:'exam';activeLessonIds?:string[];revalidationKey?:string;
  id:string;kind:'rear'|'flank'|'concentration'|'recon';summary:string;evidenceIds:string[];
  commanderTarget:ServiceCommanderAccount['commanderTarget'];status:'pending'|'queued'|'monitoring'|'verified'|'rejected';
  lessonIds:string[];acceptanceCriteria:string[];createdAt:number;updatedAt?:number;resultReason?:string;
  validation?:{rulesVersion:string;jobIds:string[];at:number};
  revalidations?:Array<{at:number;rulesVersion:string;jobIds:string[];previousStatus:ServiceCorrectiveTask['status'];previousReason:string|null;previousLessonIds:string[]}>;
  academyReport?:{issuer:'academy';caseId:string;taskId:string;commander:string;difficulty:string;lessonIds:string[];jobIds:string[];rulesVersion:string;version:number;baselineFingerprint:string;policyFingerprint:string;acceptedAt:number};
  monitoring?:{required:number;state:'awaiting_training'|'observing'|'fulfilled'|'recurrence';recurrenceEventId?:string;observations:Array<{eventId:string;reportId:string;at:number;mode:string;recurrence:boolean;evidenceIds:string[];reason:string}>};
  accountabilityHistory?:Array<{at:number;status:ServiceCorrectiveTask['status'];resultReason?:string;academyReport?:ServiceCorrectiveTask['academyReport'];monitoring?:ServiceCorrectiveTask['monitoring'];revalidationKey?:string}>;
  obligation?: {taskId:string;commanderId:string|null;mode:ServiceCaseMode;difficulty:string|null;instruction:string;inquiryId:string|null;acknowledgedAt:number|null};
}
export interface ServiceCommanderInquiry {
 revision:1;id:string;caseId:string;battleId:string;commanderId:string;mode:'brigade';difficulty:string|null;
 requestedAt:number;state:'pending'|'delivering'|'answered'|'error';attempts:number;lastAttemptAt?:number;answeredAt?:number;
 error?:string;retryAfterAt?:number;leaseToken?:string;leaseUntil?:number;
 questions:{id:string;text:string;evidenceIds:string[]}[];
 duty:{taskId:string;commanderId:string;mode:'brigade';difficulty:string|null;instruction:string;status:'issued'|'acknowledged';acknowledgedAt?:number};
 response?:{requestId:string;commanderId:string;battleId:string;at:number;source:'controller_audit';limitation:string;
  answers:{questionId:string;status:'recorded'|'statement'|'unknown'|'acknowledged';text:string;evidenceIds:string[];statementId?:string}[];
  observations:{evidenceId:string;text:string}[];
  acknowledgement:{taskId:string;commanderId:string;mode:'brigade';difficulty:string|null;at:number}};
 review?:{questionId:string;status:'record_supported'|'duty_received'|'unresolved';evidenceIds:string[]}[];
}
export function reconstructCommanderAccount(subject:ServiceReviewSubject,report?:unknown):ServiceCommanderAccount;
export function advanceServiceCase(serviceCase:ServiceCase,options?:{now?:number;force?:boolean}):ServiceCase;
export function reviewServiceStatements(serviceCase:ServiceCase):ServiceStatementReview[];
