import type {DashboardController} from '../types';
import type {EmailStatus,ReleaseReadiness,StagedInstaller} from './types';
function object(value:unknown):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid platform status response. Refresh to try again.');return value as Record<string,unknown>}
function boolean(value:unknown):boolean{if(typeof value!=='boolean')throw Error('Invalid platform status flag. Refresh to try again.');return value}
function text(value:unknown):string{if(typeof value!=='string')throw Error('Invalid platform status value. Refresh to try again.');return value}
function count(value:unknown):number{if(typeof value!=='number'||!Number.isSafeInteger(value)||value<0)throw Error('Invalid platform status count. Refresh to try again.');return value}
export function parseEmailStatus(value:unknown):EmailStatus{
 const raw=object(value),queue=object(raw.queue);
 const result:EmailStatus={configured:boolean(raw.configured),signupEnabled:boolean(raw.signupEnabled),queue:Object.fromEntries(Object.entries(queue).map(([key,value])=>[key,count(value)]))};
 if(raw.trialSignup!==undefined){const trial=object(raw.trialSignup);let plan=null;
  if(trial.plan!==null){const p=object(trial.plan);plan={planName:text(p.planName),autoPay:p.autoPay===undefined?false:boolean(p.autoPay)}}
  result.trialSignup={requested:boolean(trial.requested),emailConfigured:boolean(trial.emailConfigured),ready:boolean(trial.ready),enabled:boolean(trial.enabled),plan};
 }
 return result;
}
function parseStagedInstaller(value:unknown):StagedInstaller{
 const raw=object(value),status=text(raw.status);
 if(status==='not-configured'||status==='empty'||status==='unavailable')return {status};
 if(status!=='staged'||raw.signingProfile!=='development'||raw.productionEligible!==false)throw Error('Invalid staging status.');
 const version=text(raw.version),runId=text(raw.runId),commitSha=text(raw.commitSha),createdAt=text(raw.createdAt);
 if(!/^\d+\.\d+\.\d+$/.test(version)||!/^\d+$/.test(runId)||!/^([a-f0-9]{40})$/.test(commitSha)||!Number.isFinite(Date.parse(createdAt)))throw Error('Invalid staging details.');
 const entries=object(raw.files);
 const file=(kind:'full'|'msi'|'bootstrap')=>{const f=object(entries[kind]);return {name:text(f.name),size:count(f.size),sha256:text(f.sha256)}};
 return {status,version,runId,commitSha,createdAt,signingProfile:'development',productionEligible:false,files:{full:file('full'),msi:file('msi'),bootstrap:file('bootstrap')}};
}
export function parseReleaseReadiness(value:unknown):ReleaseReadiness{
 const raw=object(value),gates=object(raw.qualificationGates);
 const qualificationGates=Object.fromEntries(['windowsGraphicsCapture','hardwareH264Encoding','signedMsi','windows10Vm','windows11Vm','durableObjectBinding','nativeRealtimeTransport'].map(key=>[key,boolean(gates[key])]));
 return {...(raw.stagedInstaller===undefined?{}:{stagedInstaller:parseStagedInstaller(raw.stagedInstaller)}),productionEligible:boolean(raw.productionEligible),qualificationGates,signatureVerification:text(raw.signatureVerification),installerPublicationMode:text(raw.installerPublicationMode),expectedAgentVersion:text(raw.expectedAgentVersion),publishedVersion:raw.publishedVersion===null?null:text(raw.publishedVersion),productionSigned:boolean(raw.productionSigned),bootstrapReady:boolean(raw.bootstrapReady),realtimeConfigured:boolean(raw.realtimeConfigured),durableSignaling:boolean(raw.durableSignaling)};
}
export async function loadEmailStatus(controller:DashboardController,signal?:AbortSignal):Promise<EmailStatus>{return parseEmailStatus(await controller.request('/api/admin/saas/email-status',{signal}))}
export async function loadReleaseReadiness(controller:DashboardController,signal?:AbortSignal):Promise<ReleaseReadiness>{return parseReleaseReadiness(await controller.request('/api/admin/release-readiness',{signal}))}
