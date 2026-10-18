import type {Onboarding} from '../company/OnboardingProgress';
export type Plan = {updatedAt?:number;id:string;name:string;deviceLimit:number;technicianLimit:number;trialDays:number;features:Record<string,boolean>;priceMinor:number|null;currency:string;billingInterval:string};
export type Subscription = {planId:string;planName:string;status:string;storedStatus:string;expiresAt:number;revision:number;active:boolean;features:Record<string,boolean>;priceMinor:number|null;currency:string;billingInterval:string;limits:{devices:number;technicians:number}};
export type Company = {id:string;name:string;status:string;needsSetup:boolean;onboarding?:Onboarding;createdAt?:number;subscription:Subscription;usage:{devices:number;technicians:number}};
export type Summary = {workspace:{id:string;name:string;status:string};subscription:Subscription;usage:Company['usage'];plans:Plan[];platformAdmin:boolean;featureDefinitions:Record<string,string>;events:{action:string;detail:Record<string,unknown>;createdAt:number}[]};
export type EmailStatus = {configured:boolean;signupEnabled:boolean;queue:Record<string,number>};
export type ReleaseReadiness = {expectedAgentVersion:string;publishedVersion:string|null;productionSigned:boolean;bootstrapReady:boolean;realtimeConfigured:boolean;durableSignaling:boolean};
