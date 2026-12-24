import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const devices = sqliteTable(
  "devices",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().default("global"),
    ownerUserId: text("owner_user_id").notNull(),
    name: text("name").notNull(),
    secretHash: text("secret_hash").notNull(),
    pendingSecretHash: text("pending_secret_hash"),
    status: text("status").notNull().default("offline"),
    platform: text("platform"),
    hostname: text("hostname"),
    agentVersion: text("agent_version"),
    monitorsJson: text("monitors_json").notNull().default("[]"),
    selectedMonitorId: text("selected_monitor_id"),
    wolMac: text("wol_mac"),
    wolBroadcast: text("wol_broadcast"),
    streamQuality: integer("stream_quality").notNull().default(72),
    streamWidth: integer("stream_width").notNull().default(1280),
    lastSeenAt: integer("last_seen_at"),
    lastFrameAt: integer("last_frame_at"),
    accessPolicyJson: text("access_policy_json").notNull().default("{}"),
    serviceStatusJson: text("service_status_json").notNull().default("{}"),
    diagnosticsJson: text("diagnostics_json").notNull().default("{}"),
    inventoryJson: text("inventory_json").notNull().default("{}"),
    healthJson: text("health_json").notNull().default("{}"),
    lastInventoryAt: integer("last_inventory_at"),
    createdAt: integer("created_at").notNull(),
    revokedAt: integer("revoked_at"),
  },
  (table) => [
    uniqueIndex("idx_devices_secret_hash").on(table.secretHash),
    index("idx_devices_owner_last_seen").on(table.ownerUserId, table.lastSeenAt),
  ],
);

export const commands = sqliteTable(
  "commands",
  {
    id: text("id").primaryKey(),
    deviceId: text("device_id").notNull().references(() => devices.id, { onDelete: "cascade" }),
    actorUserId: text("actor_user_id").notNull(),
    type: text("type").notNull(),
    payloadJson: text("payload_json").notNull().default("{}"),
    status: text("status").notNull().default("pending"),
    createdAt: integer("created_at").notNull(),
    deliveredAt: integer("delivered_at"),
    completedAt: integer("completed_at"),
    resultJson: text("result_json"),
    attempts: integer("attempts").notNull().default(0),
  },
  (table) => [
    index("idx_commands_device_status_created").on(table.deviceId, table.status, table.createdAt),
  ],
);

export const supportSessions = sqliteTable(
  "support_sessions",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().default("global"),
    code: text("code").notNull(),
    adminUserId: text("admin_user_id").notNull(),
    adminTokenHash: text("admin_token_hash").notNull(),
    customerTokenHash: text("customer_token_hash"),
    customerName: text("customer_name"),
    status: text("status").notNull().default("waiting"),
    consentJson: text("consent_json").notNull().default("{}"),
    createdAt: integer("created_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
    connectedAt: integer("connected_at"),
    endedAt: integer("ended_at"),
  },
  (table) => [
    uniqueIndex("idx_support_sessions_code").on(table.code),
    index("idx_support_sessions_admin_created").on(table.adminUserId, table.createdAt),
  ],
);

export const signalMessages = sqliteTable(
  "signal_messages",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    sessionId: text("session_id").notNull().references(() => supportSessions.id, { onDelete: "cascade" }),
    senderRole: text("sender_role").notNull(),
    recipientRole: text("recipient_role").notNull(),
    payloadJson: text("payload_json").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("idx_signal_messages_recipient_cursor").on(table.sessionId, table.recipientRole, table.id),
    index("idx_signal_messages_created_at").on(table.createdAt),
  ],
);

export const installInvites = sqliteTable(
  "install_invites",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().default("global"),
    ownerUserId: text("owner_user_id").notNull(),
    codeHash: text("code_hash").notNull(),
    deviceName: text("device_name").notNull(),
    status: text("status").notNull().default("open"),
    consentJson: text("consent_json").notNull().default("{}"),
    createdAt: integer("created_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
    redeemedAt: integer("redeemed_at"),
    redeemedDeviceId: text("redeemed_device_id").references(() => devices.id, { onDelete: "set null" }),
  },
  (table) => [
    uniqueIndex("idx_install_invites_code_hash").on(table.codeHash),
    index("idx_install_invites_owner_created").on(table.ownerUserId, table.createdAt),
    index("idx_install_invites_status_expiry").on(table.status, table.expiresAt),
  ],
);

export const auditEvents = sqliteTable(
  "audit_events",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().default("global"),
    actorType: text("actor_type").notNull(),
    actorId: text("actor_id"),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id"),
    detailJson: text("detail_json").notNull().default("{}"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("idx_audit_created").on(table.createdAt),
    index("idx_audit_target").on(table.targetType, table.targetId, table.createdAt),
  ],
);

export const realtimeStreams = sqliteTable(
  "realtime_streams",
  {
    deviceId: text("device_id").primaryKey().references(() => devices.id, { onDelete: "cascade" }),
    desiredActive: integer("desired_active").notNull().default(0),
    generation: integer("generation").notNull().default(0),
    targetFps: integer("target_fps").notNull().default(60),
    maxWidth: integer("max_width").notNull().default(1920),
    monitorId: text("monitor_id").notNull().default("display-0"),
    publisherSessionId: text("publisher_session_id"),
    publisherMid: text("publisher_mid"),
    publisherConnectedAt: integer("publisher_connected_at"),
    leaseUntil: integer("lease_until").notNull().default(0),
    agentSeenAt: integer("agent_seen_at").notNull().default(0),
    localPaused: integer("local_paused").notNull().default(0),
    lastError: text("last_error"),
    actualFps: integer("actual_fps").notNull().default(0),
    actualWidth: integer("actual_width").notNull().default(0),
    actualHeight: integer("actual_height").notNull().default(0),
    actualBitrateKbps: integer("actual_bitrate_kbps").notNull().default(0),
    qualityProfile: text("quality_profile"),
    transportPath: text("transport_path"),
    telemetryAt: integer("telemetry_at"),
    monitorReadyRevision: integer("monitor_ready_revision"),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [index("idx_realtime_streams_active_updated").on(table.desiredActive, table.updatedAt)],
);

export const realtimeTracks = sqliteTable("realtime_tracks", {
  sessionId: text("session_id").primaryKey(),
  deviceId: text("device_id").notNull().references(() => devices.id, { onDelete: "cascade" }),
  ownerUserId: text("owner_user_id").notNull(),
  generation: integer("generation").notNull(),
  role: text("role").notNull(),
  mid: text("mid").notNull(),
  closePending: integer("close_pending").notNull().default(0),
  transportChannelId: integer("transport_channel_id"),
  transportState: integer("transport_state").notNull().default(0),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [index("idx_realtime_tracks_device_pending").on(table.deviceId, table.closePending)]);

export const realtimeViewerLeases = sqliteTable("realtime_viewer_leases", {
  id: text("id").primaryKey(),
  deviceId: text("device_id").notNull().references(() => devices.id, { onDelete: "cascade" }),
  ownerUserId: text("owner_user_id").notNull(),
  securitySessionId: text("security_session_id").notNull(),
  generation: integer("generation").notNull(),
  subscriberSessionId: text("subscriber_session_id"),
  expiresAt: integer("expires_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
  sharedInput: integer("shared_input").notNull().default(0),
}, (table) => [index("idx_realtime_viewers_device_expiry").on(table.deviceId, table.expiresAt), index("idx_realtime_viewers_security_session").on(table.securitySessionId)]);

export const technicians = sqliteTable("technicians", {
  passwordHash: text("password_hash"),
  passwordUpdatedAt: integer("password_updated_at"),
  id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().default("global"),
    platformAdmin: integer("platform_admin").notNull().default(0),
  userId: text("user_id"),
  email: text("email").notNull(),
  name: text("name").notNull(),
  role: text("role").notNull().default("viewer"),
  status: text("status").notNull().default("active"),
  totpSecretEncrypted: text("totp_secret_encrypted"),
  totpEnabled: integer("totp_enabled").notNull().default(0),
  emailVerifiedAt: integer("email_verified_at"),
  mfaVersion: integer("mfa_version").notNull().default(0),
  totpPendingEncrypted: text("totp_pending_encrypted"),
  totpPendingExpiresAt: integer("totp_pending_expires_at"),
  totpLastStep: integer("totp_last_step").notNull().default(-1),
  mfaLastUse: text("mfa_last_use"),
  createdAt: integer("created_at").notNull(),
  lastLoginAt: integer("last_login_at"),
  lastActivityAt: integer("last_activity_at"),
}, (table) => [uniqueIndex("idx_technicians_user").on(table.userId), uniqueIndex("idx_technicians_email").on(table.email)]);

export const securitySessions = sqliteTable("security_sessions", {
  authMethod: text("auth_method").notNull().default("chatgpt"),
  id: text("id").primaryKey(), userId: text("user_id").notNull(), tokenHash: text("token_hash").notNull(), ipHash: text("ip_hash").notNull(), userAgent: text("user_agent"), createdAt: integer("created_at").notNull(), lastSeenAt: integer("last_seen_at").notNull(), expiresAt: integer("expires_at").notNull(), reauthUntil: integer("reauth_until").notNull().default(0), revokedAt: integer("revoked_at"),
}, (table) => [uniqueIndex("idx_security_sessions_token").on(table.tokenHash), index("idx_security_sessions_user_active").on(table.userId, table.revokedAt, table.expiresAt)]);

export const securitySettings = sqliteTable("security_settings", {
  id: text("id").primaryKey(), sessionTimeoutMinutes: integer("session_timeout_minutes").notNull().default(30), sensitiveReauthMinutes: integer("sensitive_reauth_minutes").notNull().default(5), ipAllowlist: text("ip_allowlist").notNull().default(""), updatedAt: integer("updated_at").notNull(),
});

export const deviceGroups = sqliteTable("device_groups", {
  id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().default("global"), name: text("name").notNull(), createdBy: text("created_by").notNull(), createdAt: integer("created_at").notNull(),
});

export const deviceGroupMembers = sqliteTable("device_group_members", {
  groupId: text("group_id").notNull().references(() => deviceGroups.id, { onDelete: "cascade" }), deviceId: text("device_id").notNull().references(() => devices.id, { onDelete: "cascade" }),
}, (table) => [primaryKey({ columns: [table.groupId, table.deviceId] })]);

export const devicePermissions = sqliteTable("device_permissions", {
  technicianId: text("technician_id").notNull().references(() => technicians.id, { onDelete: "cascade" }), deviceId: text("device_id").notNull().references(() => devices.id, { onDelete: "cascade" }), canView: integer("can_view").notNull().default(1), canControl: integer("can_control").notNull().default(0),
}, (table) => [primaryKey({ columns: [table.technicianId, table.deviceId] })]);

export const groupPermissions = sqliteTable("group_permissions", {
  technicianId: text("technician_id").notNull().references(() => technicians.id, { onDelete: "cascade" }), groupId: text("group_id").notNull().references(() => deviceGroups.id, { onDelete: "cascade" }), canView: integer("can_view").notNull().default(1), canControl: integer("can_control").notNull().default(0),
}, (table) => [primaryKey({ columns: [table.technicianId, table.groupId] })]);

export const securityEvents = sqliteTable("security_events", {
  id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().default("global"), userId: text("user_id"), email: text("email"), eventType: text("event_type").notNull(), ipHash: text("ip_hash"), detailJson: text("detail_json").notNull().default("{}"), createdAt: integer("created_at").notNull(),
}, (table) => [index("idx_security_events_created").on(table.createdAt)]);

export const fileTransfers = sqliteTable("file_transfers", {
  id: text("id").primaryKey(),
  deviceId: text("device_id").notNull().references(() => devices.id, { onDelete: "cascade" }),
  actorUserId: text("actor_user_id").notNull(),
  direction: text("direction").notNull(),
  filename: text("filename").notNull(),
  remotePath: text("remote_path"),
  objectKey: text("object_key"),
  sizeBytes: integer("size_bytes").notNull().default(0),
  status: text("status").notNull().default("pending"),
  errorMessage: text("error_message"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
}, (table) => [index("idx_file_transfers_device_created").on(table.deviceId, table.createdAt), index("idx_file_transfers_expiry").on(table.expiresAt)]);

export const deviceControlLeases = sqliteTable("device_control_leases", {
  deviceId: text("device_id").primaryKey().references(() => devices.id, { onDelete: "cascade" }),
  sessionId: text("session_id").notNull(),
  technicianId: text("technician_id").notNull(),
  technicianName: text("technician_name").notNull(),
  acquiredAt: integer("acquired_at").notNull(),
  lastSeenAt: integer("last_seen_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
}, (table) => [index("idx_device_control_leases_expiry").on(table.expiresAt)]);

export const connectionEvents = sqliteTable("connection_events", {
  id: text("id").primaryKey().notNull(),
  deviceId: text("device_id").notNull().references(() => devices.id, { onDelete: "cascade" }),
  viewerId: text("viewer_id").notNull(),
  actorUserId: text("actor_user_id"),
  source: text("source").notNull(),
  generation: integer("generation").notNull().default(0),
  layer: text("layer").notNull(),
  code: text("code").notNull(),
  severity: text("severity").notNull(),
  message: text("message").notNull(),
  detailJson: text("detail_json").notNull().default("{}"),
  createdAt: integer("created_at").notNull(),
}, (table) => [index("idx_connection_events_device_time").on(table.deviceId, table.createdAt), index("idx_connection_events_time").on(table.createdAt)]);

export const automationJobs = sqliteTable("automation_jobs", {
  id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().default("global"),
  name: text("name").notNull(),
  operationType: text("operation_type").notNull(),
  deviceIdsJson: text("device_ids_json").notNull().default("[]"),
  status: text("status").notNull().default("draft"),
  maintenanceWindow: text("maintenance_window"),
  retryLimit: integer("retry_limit").notNull().default(2),
  createdBy: text("created_by").notNull(),
  createdAt: integer("created_at").notNull(),
  startedAt: integer("started_at"),
  completedAt: integer("completed_at"),
});

export const automationJobResults = sqliteTable("automation_job_results", {
  jobId: text("job_id").notNull().references(() => automationJobs.id, { onDelete: "cascade" }),
  deviceId: text("device_id").notNull().references(() => devices.id, { onDelete: "cascade" }),
  operationJobId: text("operation_job_id"),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  resultJson: text("result_json"),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [primaryKey({ columns: [table.jobId, table.deviceId] })]);

export const passwordTokens = sqliteTable("password_tokens", {
  tokenHash: text("token_hash").primaryKey(), technicianId: text("technician_id").notNull().references(() => technicians.id, {onDelete: "cascade"}),
  expiresAt: integer("expires_at").notNull(), usedBy: text("used_by"), createdAt: integer("created_at").notNull(),
});

export const agentUpdateReleases = sqliteTable("agent_update_releases", {
  version: text("version").primaryKey(),
  sha256: text("sha256").notNull(),
  publisherThumbprint: text("publisher_thumbprint").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  publishedAt: integer("published_at").notNull(),
  active: integer("active").notNull().default(0),
});

export const agentUpdatePolicy = sqliteTable("agent_update_policy", {
  id: text("id").primaryKey(),
  enabled: integer("enabled").notNull().default(0),
  rolloutPercent: integer("rollout_percent").notNull().default(0),
  autoPauseFailures: integer("auto_pause_failures").notNull().default(3),
  updatedBy: text("updated_by"),
  updatedAt: integer("updated_at").notNull(),
});

export const agentUpdateAssignments = sqliteTable("agent_update_assignments", {
  deviceId: text("device_id").primaryKey().references(() => devices.id, { onDelete: "cascade" }),
  ring: text("ring").notNull().default("general"),
});

export const agentUpdateAttempts = sqliteTable("agent_update_attempts", {
  id: text("id").primaryKey(),
  deviceId: text("device_id").notNull().references(() => devices.id, { onDelete: "cascade" }),
  fromVersion: text("from_version"),
  targetVersion: text("target_version").notNull(),
  status: text("status").notNull().default("offered"),
  message: text("message"),
  offeredAt: integer("offered_at").notNull(),
  startedAt: integer("started_at"),
  completedAt: integer("completed_at"),
}, (table) => [uniqueIndex("idx_agent_update_attempt_device_target").on(table.deviceId, table.targetVersion), index("idx_agent_update_attempt_status_time").on(table.status, table.offeredAt)]);

export const workspaces = sqliteTable("workspaces", { id:text("id").primaryKey(),name:text("name").notNull(),status:text("status").notNull().default("active"),createdAt:integer("created_at").notNull(),updatedAt:integer("updated_at").notNull() });
export const subscriptionPlans = sqliteTable("subscription_plans", {id:text("id").primaryKey(),name:text("name").notNull(),deviceLimit:integer("device_limit").notNull(),technicianLimit:integer("technician_limit").notNull(),trialDays:integer("trial_days").notNull(),featuresJson:text("features_json").notNull().default("{}"),priceMinor:integer("price_minor"),currency:text("currency").notNull().default("INR"),billingInterval:text("billing_interval").notNull().default("month"),public:integer("public").notNull().default(1),updatedAt:integer("updated_at").notNull()});
export const workspaceSubscriptions = sqliteTable("workspace_subscriptions", {workspaceId:text("workspace_id").primaryKey().references(()=>workspaces.id),planId:text("plan_id").notNull().references(()=>subscriptionPlans.id),status:text("status").notNull(),expiresAt:integer("expires_at").notNull(),billingMode:text("billing_mode").notNull().default("manual"),revision:integer("revision").notNull().default(1),updatedAt:integer("updated_at").notNull(),updatedBy:text("updated_by"),changeId:text("change_id")});
export const subscriptionEvents = sqliteTable("subscription_events", {id:text("id").primaryKey(),workspaceId:text("workspace_id").notNull().references(()=>workspaces.id),actorUserId:text("actor_user_id").notNull(),action:text("action").notNull(),detailJson:text("detail_json").notNull().default("{}"),createdAt:integer("created_at").notNull()});

export const workspaceOnboarding = sqliteTable("workspace_onboarding", {workspaceId:text("workspace_id").primaryKey().references(()=>workspaces.id,{onDelete:"cascade"}),firstVideoAt:integer("first_video_at").notNull()});

export const teamInvitations = sqliteTable("team_invitations", {id:text("id").primaryKey(),workspaceId:text("workspace_id").notNull().references(()=>workspaces.id),email:text("email").notNull(),name:text("name").notNull(),role:text("role").notNull(),tokenHash:text("token_hash").notNull().unique(),status:text("status").notNull().default("pending"),createdBy:text("created_by").notNull().references(()=>technicians.id),createdAt:integer("created_at").notNull(),expiresAt:integer("expires_at").notNull(),lastSentAt:integer("last_sent_at").notNull(),revision:integer("revision").notNull().default(1),acceptedAt:integer("accepted_at"),acceptedTechnicianId:text("accepted_technician_id")});

export const accountEmailDeliveryEvents = sqliteTable("account_email_delivery_events", {id:text("id").primaryKey(),providerId:text("provider_id").notNull(),status:text("status").notNull(),priority:integer("priority").notNull(),occurredAt:integer("occurred_at").notNull(),receivedAt:integer("received_at").notNull()},table=>[index("idx_email_delivery_provider").on(table.providerId,table.priority,table.occurredAt,table.id),index("idx_email_delivery_retention").on(table.receivedAt)]);

export const companySetupInvitations = sqliteTable("company_setup_invitations",{workspaceId:text("workspace_id").primaryKey().references(()=>workspaces.id),technicianId:text("technician_id").notNull().references(()=>technicians.id),email:text("email").notNull(),tokenHash:text("token_hash").notNull().unique(),issuedBy:text("issued_by").notNull().references(()=>technicians.id),status:text("status").notNull().default("pending"),revision:integer("revision").notNull().default(1),createdAt:integer("created_at").notNull(),lastSentAt:integer("last_sent_at").notNull(),expiresAt:integer("expires_at").notNull(),acceptedAt:integer("accepted_at")});

export const subscriptionReminderPolicies=sqliteTable("subscription_reminder_policies",{workspaceId:text("workspace_id").primaryKey().references(()=>workspaces.id),enabled:integer("enabled").notNull().default(0),recipientId:text("recipient_id").references(()=>technicians.id),stagesJson:text("stages_json").notNull().default("[7,3,1,0]"),revision:integer("revision").notNull().default(1),updatedAt:integer("updated_at").notNull(),updatedBy:text("updated_by").notNull(),changeId:text("change_id").notNull()});
export const subscriptionReminders=sqliteTable("subscription_reminders",{id:text("id").primaryKey(),workspaceId:text("workspace_id").notNull().references(()=>workspaces.id),subscriptionRevision:integer("subscription_revision").notNull(),subscriptionStatus:text("subscription_status").notNull(),subscriptionExpiresAt:integer("subscription_expires_at").notNull(),stage:integer("stage").notNull(),recipientId:text("recipient_id").notNull().references(()=>technicians.id),outboxId:text("outbox_id").notNull().unique(),createdAt:integer("created_at").notNull()},table=>[uniqueIndex("idx_subscription_reminder_cycle").on(table.workspaceId,table.subscriptionRevision,table.stage),index("idx_subscription_reminders_workspace").on(table.workspaceId,table.createdAt)]);

export const productEnquiries=sqliteTable("product_enquiries",{id:text("id").primaryKey(),requestHash:text("request_hash").notNull().unique(),contentHash:text("content_hash").notNull(),emailHash:text("email_hash").notNull(),ipHash:text("ip_hash").notNull(),payloadEncrypted:text("payload_encrypted").notNull(),status:text("status").notNull().default("new"),revision:integer("revision").notNull().default(1),outboxId:text("outbox_id").notNull().unique(),createdAt:integer("created_at").notNull(),updatedAt:integer("updated_at").notNull(),updatedBy:text("updated_by")},table=>[index("idx_enquiries_created").on(table.createdAt,table.id),index("idx_enquiries_email").on(table.emailHash,table.createdAt),index("idx_enquiries_ip").on(table.ipHash,table.createdAt)]);

export const accountEmailAttempts = sqliteTable("account_email_attempts", {
  id: text("id").primaryKey().notNull(),
  emailHash: text("email_hash").notNull(),
  ipHash: text("ip_hash").notNull(),
  createdAt: integer("created_at").notNull(),
}, (table) => [
  index("idx_account_email_rate").on(table.createdAt, table.emailHash, table.ipHash),
]);

export const accountEmailOutbox = sqliteTable("account_email_outbox", {
  id: text("id").primaryKey().notNull(),
  kind: text("kind").notNull(),
  recipient: text("recipient").notNull(),
  payloadEncrypted: text("payload_encrypted"),
  tokenHash: text("token_hash"),
  tokenKind: text("token_kind"),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
  status: text("status").notNull().default('pending'),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: integer("next_attempt_at").notNull(),
  leaseUntil: integer("lease_until").notNull().default(0),
  providerId: text("provider_id"),
  errorCode: text("error_code"),
}, (table) => [
  index("idx_email_outbox_invitation").on(table.tokenHash, table.tokenKind, table.createdAt, table.id),
  index("idx_email_outbox_provider").on(table.providerId),
  index("idx_email_outbox_due").on(table.status, table.nextAttemptAt, table.leaseUntil),
  check("account_email_status", sql`${table.status} IN ('pending','sending','sent','failed','cancelled')`),
]);

export const accountSignupRequests = sqliteTable("account_signup_requests", {
  phase: text("phase").notNull().default("link"),
  tokenHash: text("token_hash").primaryKey().notNull(),
  email: text("email").notNull(),
  name: text("name").notNull(),
  companyName: text("company_name").notNull(),
  planId: text("plan_id").notNull(),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
  usedBy: text("used_by"),
}, (table) => [
  index("idx_signup_email").on(table.email, table.createdAt),
]);

export const mfaLoginChallenges = sqliteTable("mfa_login_challenges", {
  tokenHash: text("token_hash").primaryKey().notNull(),
  bindingHash: text("binding_hash").notNull(),
  technicianId: text("technician_id").notNull(),
  passwordHash: text("password_hash").notNull(),
  mfaVersion: integer("mfa_version").notNull(),
  ipHash: text("ip_hash").notNull(),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
  attempts: integer("attempts").notNull().default(0),
  usedBy: text("used_by"),
}, (table) => [
  index("idx_mfa_challenge_expiry").on(table.expiresAt),
]);

export const mfaRecoveryCodes = sqliteTable("mfa_recovery_codes", {
  technicianId: text("technician_id").notNull(),
  codeHash: text("code_hash").notNull(),
  createdAt: integer("created_at").notNull(),
  usedBy: text("used_by"),
}, (table) => [
  primaryKey({ columns: [table.technicianId, table.codeHash] }),
]);

export const nativeLaunchSessions = sqliteTable("native_launch_sessions", {
  id: text("id").primaryKey().notNull(),
  ticketHash: text("ticket_hash").notNull(),
  sessionHash: text("session_hash"),
  deviceId: text("device_id").notNull().references(() => devices.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull(),
  technicianId: text("technician_id").notNull(),
  role: text("role").notNull(),
  ipHash: text("ip_hash").notNull(),
  createdAt: integer("created_at").notNull(),
  ticketExpiresAt: integer("ticket_expires_at").notNull(),
  sessionExpiresAt: integer("session_expires_at").notNull(),
  redeemedAt: integer("redeemed_at"),
  revokedAt: integer("revoked_at"),
  parentSessionId: text("parent_session_id"),
  viewOnly: integer("view_only").notNull().default(0),
  lastSeenAt: integer("last_seen_at"),
}, (table) => [
  index("idx_native_launch_parent").on(table.parentSessionId),
  index("idx_native_launch_expiry").on(table.sessionExpiresAt),
  uniqueIndex("idx_native_launch_session").on(table.sessionHash),
  uniqueIndex("idx_native_launch_ticket").on(table.ticketHash),
]);

export const operationJobs = sqliteTable("operation_jobs", {
  id: text("id").primaryKey().notNull(),
  deviceId: text("device_id").notNull().references(() => devices.id, { onDelete: "cascade" }),
  actorUserId: text("actor_user_id").notNull(),
  operationType: text("operation_type").notNull(),
  status: text("status").notNull().default('pending'),
  requestJson: text("request_json").notNull().default('{}'),
  resultJson: text("result_json"),
  createdAt: integer("created_at").notNull(),
  startedAt: integer("started_at"),
  completedAt: integer("completed_at"),
  expiresAt: integer("expires_at").notNull(),
}, (table) => [
  index("idx_operation_jobs_device_created").on(table.deviceId, table.createdAt),
]);

export const recordingPolicies = sqliteTable("recording_policies", {
  id: text("id").primaryKey().notNull(),
  enabled: integer("enabled").notNull().default(0),
  retentionDays: integer("retention_days").notNull().default(7),
  requireReason: integer("require_reason").notNull().default(1),
  allowDownload: integer("allow_download").notNull().default(0),
  maxDurationMinutes: integer("max_duration_minutes").notNull().default(30),
  updatedBy: text("updated_by"),
  updatedAt: integer("updated_at").notNull(),
});

export const sessionRecordings = sqliteTable("session_recordings", {
  id: text("id").primaryKey().notNull(),
  deviceId: text("device_id").notNull().references(() => devices.id, { onDelete: "cascade" }),
  actorUserId: text("actor_user_id").notNull(),
  reason: text("reason"),
  status: text("status").notNull().default('recording'),
  objectKey: text("object_key"),
  mimeType: text("mime_type"),
  sizeBytes: integer("size_bytes").notNull().default(0),
  startedAt: integer("started_at").notNull(),
  completedAt: integer("completed_at"),
  expiresAt: integer("expires_at").notNull(),
  errorMessage: text("error_message"),
}, (table) => [
  index("idx_session_recordings_expiry").on(table.expiresAt),
  index("idx_session_recordings_device_started").on(table.deviceId, table.startedAt),
]);

export const wakeAttempts = sqliteTable("wake_attempts", {
  id: text("id").primaryKey().notNull(),
  targetDeviceId: text("target_device_id").notNull().references(() => devices.id, { onDelete: "cascade" }),
  relayDeviceId: text("relay_device_id").notNull().references(() => devices.id, { onDelete: "cascade" }),
  actorUserId: text("actor_user_id").notNull(),
  macAddress: text("mac_address").notNull(),
  status: text("status").notNull().default('pending'),
  resultJson: text("result_json"),
  createdAt: integer("created_at").notNull(),
  completedAt: integer("completed_at"),
}, (table) => [
  index("idx_wake_attempts_target_created").on(table.targetDeviceId, table.createdAt),
]);

export const testBillingSubscriptions = sqliteTable("test_billing_subscriptions", {
  id: text("id").primaryKey().notNull(),
  workspaceId: text("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  providerPlanId: text("provider_plan_id").notNull(),
  planId: text("plan_id").notNull(),
  amountMinor: integer("amount_minor").notNull(),
  currency: text("currency").notNull(),
  billingInterval: text("billing_interval").notNull(),
  providerId: text("provider_id").unique(),
  checkoutUrl: text("checkout_url"),
  status: text("status").notNull(),
  providerUpdatedAt: integer("provider_updated_at").notNull().default(0),
  createdAt: integer("created_at").notNull(),
}, (table) => [
  check("test_billing_positive_amount", sql`${table.amountMinor} > 0`),
  uniqueIndex("idx_test_billing_open_workspace").on(table.workspaceId).where(sql`${table.status} NOT IN ('cancelled','completed','expired','failed')`),
]);

export const testBillingEvents = sqliteTable("test_billing_events", {
  id: text("id").primaryKey().notNull(),
  accountId: text("account_id").notNull(),
  eventType: text("event_type").notNull(),
  providerSubscriptionId: text("provider_subscription_id"),
  providerPaymentId: text("provider_payment_id"),
  amountMinor: integer("amount_minor"),
  eventAt: integer("event_at").notNull(),
}, (table) => [
  index("idx_test_billing_event_subscription").on(table.providerSubscriptionId,table.eventAt),
  index("idx_test_billing_event_payment").on(table.providerPaymentId,table.eventAt),
]);

export const platformSupportGrants = sqliteTable("platform_support_grants", {
  workspaceId: text("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  ownerTechnicianId: text("owner_technician_id").notNull().references(() => technicians.id, { onDelete: "cascade" }),
  grantedBy: text("granted_by").notNull(),
  canControl: integer("can_control").notNull().default(0),
  canRecord: integer("can_record").notNull().default(0),
  canDeleteRecordings: integer("can_delete_recordings").notNull().default(0),
  expiresAt: integer("expires_at").notNull(),
}, table => [
  primaryKey({ columns: [table.workspaceId, table.ownerTechnicianId] }),
  check("support_can_control", sql`${table.canControl} IN (0, 1)`),
  check("support_can_record", sql`${table.canRecord} IN (0, 1)`),
  check("support_can_delete_recordings", sql`${table.canDeleteRecordings} IN (0, 1)`),
]);

export const razorpaySubscriptions = sqliteTable("razorpay_subscriptions", {
  trialEnd: integer("trial_end"),
  id: text("id").primaryKey().notNull(),
  mode: text("mode").notNull(),
  workspaceId: text("workspace_id").notNull().references(() => workspaces.id),
  planId: text("plan_id").notNull().references(() => subscriptionPlans.id),
  providerPlanId: text("provider_plan_id").notNull(),
  providerId: text("provider_id"),
  amountMinor: integer("amount_minor").notNull(),
  billingInterval: text("billing_interval").notNull(),
  billingCycles: integer("billing_cycles").notNull(),
  licenseRevision: integer("license_revision").notNull(),
  paidThrough: integer("paid_through").notNull().default(0),
  status: text("status").notNull(),
  checkoutUrl: text("checkout_url"),
  cancelScheduled: integer("cancel_scheduled").notNull().default(0),
  providerUpdatedAt: integer("provider_updated_at").notNull().default(0),
  reconcileAfter: integer("reconcile_after").notNull().default(0),
  createdAt: integer("created_at").notNull(),
}, (table) => [
  uniqueIndex("idx_razorpay_provider").on(table.mode,table.providerId),
  uniqueIndex("idx_razorpay_open_workspace").on(table.mode,table.workspaceId).where(sql`${table.status} NOT IN ('cancelled','completed','expired')`),
  index("idx_razorpay_workspace").on(table.mode,table.workspaceId,table.createdAt),
  index("idx_razorpay_subscription_reconciliation").on(table.mode,table.reconcileAfter,table.createdAt),
]);

export const razorpayEvents = sqliteTable("razorpay_events", {
  mode: text("mode").notNull(),
  id: text("id").notNull(),
  eventType: text("event_type").notNull(),
  checkoutId: text("checkout_id").references(() => razorpaySubscriptions.id),
  paymentId: text("payment_id"),
  eventAt: integer("event_at").notNull(),
}, (table) => [
  primaryKey({columns:[table.mode,table.id]}),
  index("idx_razorpay_events_checkout").on(table.checkoutId,table.eventAt),
]);

export const razorpayPayments = sqliteTable("razorpay_payments", {
  mode: text("mode").notNull(),
  id: text("id").notNull(),
  checkoutId: text("checkout_id").notNull().references(() => razorpaySubscriptions.id),
  amountMinor: integer("amount_minor").notNull(),
  cycleEnd: integer("cycle_end").notNull(),
  receipt: text("receipt").notNull(),
  accessApplied: integer("access_applied").notNull().default(0),
  reconcileAfter: integer("reconcile_after").notNull().default(0),
}, (table) => [
  primaryKey({columns:[table.mode,table.id]}),
  index("idx_razorpay_payments_checkout").on(table.checkoutId,table.cycleEnd),
  index("idx_razorpay_payment_reconciliation").on(table.mode,table.reconcileAfter,table.cycleEnd),
]);

export const razorpayRefunds = sqliteTable("razorpay_refunds", {
  mode: text("mode").notNull(),
  id: text("id").notNull(),
  paymentId: text("payment_id").notNull(),
  amountMinor: integer("amount_minor").notNull(),
}, (table) => [
  primaryKey({columns:[table.mode,table.id]}),
  index("idx_razorpay_refunds_payment").on(table.mode,table.paymentId),
]);
