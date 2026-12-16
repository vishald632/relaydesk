export type UserRole='administrator'|'technician'|'viewer';
export type UserStatus='active'|'disabled';
export type CompanyUser={id:string;name:string;email:string;role:UserRole;status:UserStatus;totpEnabled:boolean;createdAt:number;lastLoginAt:number|null};
export type UserDirectory={current:{technicianId:string;workspaceId:string;email:string;role:UserRole;twoFactorEnabled:boolean};users:CompanyUser[];groups:Array<{id:string;name:string}>;devicePermissions:Array<{technicianId:string;deviceId:string;canControl:boolean}>;groupPermissions:Array<{technicianId:string;groupId:string;canControl:boolean}>;policy:{sessionTimeoutMinutes:number;ipAllowlist:string};activeLogins:number};
export type ManualUserDraft={name:string;email:string;role:UserRole};
