export type Monitor = {
  id: string;
  name: string;
  primary?: boolean;
  width?: number;
  height?: number;
};

export type Device = {
  id: string;
  name: string;
  online: boolean;
  connectionReadiness?: {state:"offline"|"paused"|"checking"|"warm"|"active"|"prepared"|"ready";lastMediaAt:number|null};
  hostname?: string;
  platform?: string;
  agentVersion?: string;
  latestAgentVersion?: string;
  updateAvailable?: boolean;
  lastSeenAt?: number;
  revokedAt?: number;
  automaticUpdateConfigured?: boolean;
  updateRing?: "canary" | "general" | "hold";
  groups?: Array<{ id: string; name: string }>;
  diagnostics?: Record<string, { state?: string; detail?: string } | null>;
  inventory?: Record<string, unknown>;
  health?: Record<string, unknown>;
  capabilities?: { reported?: boolean; commands: string[] | null; operations: string[] | null; networkAdapters?: Array<{name: string; address: string; mask: string; broadcast: string; macAddress: string}> };
  permissions?: {canControl: boolean};
  accessPolicy?: { clipboardMode: "approval" | "unattended" | "disabled"; fileMode: "approval" | "unattended" | "disabled" };
  readiness?: { serviceOnline: boolean; desktopOnline: boolean; desktopState: string; privilegedReady: boolean; videoState: string; videoDetail: string; serviceVersion: string };
  wakeOnLan?: { macAddress?: string; broadcastAddress?: string };
  monitors?: Monitor[];
};

export type FleetQuery = {search:string;group:string;status:string;page:number};
export type Overview = {
  fleet?: {total:number;page:number;pages:number;enrolled:number;online:number;attention:number;groups:Array<{id:string;name:string}>};
  devices: Device[];
  disabledDevices: Device[];
  latestAgentVersion: string;
  openSessions: number;
  actionsToday: number;
  architecture?: {
    controlPlane: PlaneHealth;
    sessionCoordinator: PlaneHealth;
    mediaRelay: PlaneHealth;
    turnRelay?: PlaneHealth;
    nativeAgents: PlaneHealth;
  };
};

export type View = "company-settings" | "settings" | "enquiries" | "owner-overview" | "customers" | "plans" | "subscriptions" | "email" | "operations" | "company-overview" | "devices" | "recordings" | "diagnostics" | "automation" | "security" | "audit" | "billing";
export type FeatureNode = { tag: string; attrs: Record<string, string | boolean>; children: Array<FeatureNode | string> };
export type DashboardSnapshot = {
  devices: Device[]; disabledDevices: Device[]; selectedId: string; currentView: View;
  consoleMode?:"owner"|"company"|"legacy"; workspace?:{id:string;name:string}; platformAdmin?: boolean; features?: Record<string,boolean>; overview: Overview | null; loading: boolean; error: string; role: string; ready: boolean;
};
export type DashboardController = {
  request: (url: string, options?: RequestInit) => Promise<unknown>;
  setFleetQuery?: (query: FleetQuery) => void;
  refresh: () => Promise<void>; refreshSecurity?: () => Promise<void>; endOwnSession?: () => void; openAuditReport?: (event:{targetId:string;operationId:string}) => Promise<void>; select: (id: string) => void; navigate: (view: View) => void;
  openViewer: (id: string, viewOnly?: boolean) => void; notify: (message: string, error?: boolean) => void;
  repair: () => Promise<void>; resetVideo?: () => Promise<void>; restore: (id: string) => Promise<void>; disable: () => Promise<void>;
  wake: () => Promise<void>; enroll: () => void;
  clearSelection: () => void; role: () => string;
};
export type ConnectionEvent = {
  id: string; deviceId: string; deviceName: string; viewerId: string; generation: number;
  source: string; layer: string; code: string; severity: string; message: string;
  createdAt: number; detail: Record<string, unknown>;
};
export type SavedRecording = {
  id: string; deviceId: string; deviceName: string; reason: string; status: string;
  sizeBytes: number; startedAt: number; expiresAt: number; errorMessage?: string;
};
export type RecordingPolicy = { enabled: boolean; retentionDays: number; requireReason: boolean; allowDownload: boolean; maxDurationMinutes: number };

export type PlaneHealth = {
  state: "healthy" | "fallback" | "setup" | "idle" | "warning";
  detail: string;
};
