import type {ServiceCase,ServiceCommanderInquiry,ServiceReviewSubject,ServiceControllerAssessment} from './service-investigations.mjs';
export function correctiveDuty(kind:ServiceReviewSubject['kind']):string;
export function createCommanderInquiry(serviceCase:ServiceCase,now:number):ServiceCommanderInquiry|null;
export function respondToCommanderInquiry(input:{request:ServiceCommanderInquiry;serviceCase:ServiceCase;now:number}):Promise<NonNullable<ServiceCommanderInquiry['response']>>;
export function acceptCommanderReply(request:ServiceCommanderInquiry,reply:unknown,serviceCase:ServiceCase):ServiceCommanderInquiry;
export function assessCommanderReply(serviceCase:ServiceCase):ServiceControllerAssessment;

export function normalizeOrderExecution(value:unknown,start:number|null,end:number|null):NonNullable<import('./service-investigations.mjs').ServiceCaseEvidence['orderExecution']>|null;
