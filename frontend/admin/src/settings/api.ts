import type {DashboardController} from '../types';
import type {EmailStatus,ReleaseReadiness} from './types';
function object(value:unknown):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid platform status response. Refresh to try again.');return value as Record<string,unknown>}
function boolean(value:unknown):boolean{if(typeof value!=='boolean')throw Error('Invalid platform status flag. Refresh to try again.');return value}
function text(value:unknown):string{if(typeof value!=='string')throw Error('Invalid platform status value. Refresh to try again.');return value}
function count(value:unknown):number{if(typeof value!=='number'||!Number.isSafeInteger(value)||value<0)throw Error('Invalid platform status count. Refresh to try again.');return value}
export function parseEmailStatus(value:unknown):EmailStatus{
 const raw=object(value),queue=object(raw.queue);
 const result:EmailStatus={configured:boolean(raw.configured),signupEnabled:boolean(raw.signupEnabled),queue:Object.fromEntries(Object.entries(queue).map(([key,value])=>[key,count(value)]))};
 if(raw.trialSignup!==undefined){const trial=object(raw.trialSignup);let plan=null;
  if(trial.plan!==null){const p=object(trial.plan);plan={planId:text(p.planId),planName:text(p.planName),trialDays:count(p.trialDays),devices:count(p.devices),technicians:count(p.technicians)}}
  result.trialSignup={requested:boolean(trial.requested),emailConfigured:boolean(trial.emailConfigured),ready:boolean(trial.ready),enabled:boolean(trial.enabled),plan};
 }
 return result;
}
export function parseReleaseReadiness(value:unknown):ReleaseReadiness{
 const raw=object(value),gates=object(raw.qualificationGates);
 const qualificationGates=Object.fromEntries(['windowsGraphicsCapture','hardwareH264Encoding','signedMsi','windows10Vm','windows11Vm','durableObjectBinding','nativeRealtimeTransport'].map(key=>[key,boolean(gates[key])]));
 return {productionEligible:boolean(raw.productionEligible),qualificationGates,signatureVerification:text(raw.signatureVerification),installerPublicationMode:text(raw.installerPublicationMode),expectedAgentVersion:text(raw.expectedAgentVersion),publishedVersion:raw.publishedVersion===null?null:text(raw.publishedVersion),productionSigned:boolean(raw.productionSigned),bootstrapReady:boolean(raw.bootstrapReady),realtimeConfigured:boolean(raw.realtimeConfigured),durableSignaling:boolean(raw.durableSignaling)};
}
export async function loadEmailStatus(controller:DashboardController,signal?:AbortSignal):Promise<EmailStatus>{return parseEmailStatus(await controller.request('/api/admin/saas/email-status',{signal}))}
export async function loadReleaseReadiness(controller:DashboardController,signal?:AbortSignal):Promise<ReleaseReadiness>{return parseReleaseReadiness(await controller.request('/api/admin/release-readiness',{signal}))}
