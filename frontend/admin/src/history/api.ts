import type {DashboardController} from '../types';
export type HistoryMode='audit'|'security';
export type HistoryFilters={q:string;period:string;since:number;actor:string;category:string};
export type HistoryEvent={id:string;createdAt:number;title:string;code:string;account:string;summary:string;needsReview:boolean;targetType:string;targetId:string|null;operationId:string|null;details:Array<{label:string;value:string}>};
export type HistoryPage={events:HistoryEvent[];hasMore:boolean;nextCursor:string|null};
function object(value:unknown):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid event history response. Refresh to try again.');return value as Record<string,unknown>}
function text(value:unknown):string{if(typeof value!=='string')throw Error('Invalid event information.');return value}
function timestamp(value:unknown):number{if(typeof value!=='number'||!Number.isSafeInteger(value)||value<0)throw Error('Invalid event timestamp.');return value}
function flag(value:unknown):boolean{if(typeof value!=='boolean')throw Error('Invalid history pagination or review flag.');return value}
export function historyQuery(filters:HistoryFilters,cursor:string|null=null,limit=50){const query=new URLSearchParams({limit:String(limit),q:filters.q,since:String(filters.since),actor:filters.actor,category:filters.category});if(cursor)query.set('cursor',cursor);return query.toString()}
export function historyExport(filters:HistoryFilters){return '/api/admin/audit.csv?'+historyQuery(filters,null,1000)}
const eventTitles:Record<string,string>={'password.login_succeeded':'Password sign-in succeeded','password.login_failed':'Password sign-in failed','login.succeeded':'Sign-in succeeded','login.denied':'Sign-in denied','login.2fa_failed':'Authenticator verification failed','login.rate_limited':'Sign-in rate limit reached','reauth.succeeded':'Identity confirmed','reauth.failed':'Identity confirmation failed','2fa.enabled':'Authenticator enabled','mfa.recovery_used':'Recovery code used','session.revoked':'Login ended','settings.updated':'Security policy updated','technician.updated':'Account access updated','technician.saved':'Account access saved','group.saved':'Device group saved','permissions.updated':'Device assignments updated','saas.company.created':'Customer company created'};
export function parseHistory(value:unknown,mode:HistoryMode,workspaceId?:string):HistoryPage{
 const raw=object(value);if(typeof raw.workspaceId!=='string'||workspaceId&&raw.workspaceId!==workspaceId)throw Error('The company context changed. Refresh before reviewing events.');
 if(!Array.isArray(raw.events))throw Error('Incomplete event history.');const hasMore=flag(raw.hasMore),nextCursor=raw.nextCursor===null?null:text(raw.nextCursor);if(hasMore!==Boolean(nextCursor))throw Error('Invalid history pagination.');
 return {hasMore,nextCursor,events:raw.events.map(value=>{const row=object(value),code=text(mode==='audit'?row.action:row.type);const base={id:text(row.id),createdAt:timestamp(row.createdAt),code,title:eventTitles[code]||code.replace(/[_.-]+/g,' ').replace(/^./,c=>c.toUpperCase()).replace(/^Saas /,'SaaS ')};
  if(mode==='audit')return {...base,account:text(row.actorLabel),summary:text(row.detailSummary),needsReview:false,targetType:text(row.targetType),targetId:row.targetId===null?null:text(row.targetId),operationId:row.operationId===null?null:text(row.operationId),details:[]};
  if(!Array.isArray(row.details))throw Error('Invalid security event details.');return {...base,account:text(row.email)||'Unknown account',summary:'',needsReview:flag(row.needsReview),targetType:'',targetId:null,operationId:null,details:row.details.map(value=>{const item=object(value);return {label:text(item.label),value:text(item.value)}})};
 })};
}
export async function loadHistory(controller:DashboardController,mode:HistoryMode,filters:HistoryFilters,cursor:string|null,signal?:AbortSignal,workspaceId?:string){const path=mode==='audit'?'/api/admin/audit':'/api/admin/security/events';return parseHistory(await controller.request(path+'?'+historyQuery(filters,cursor),{signal}),mode,workspaceId)}
