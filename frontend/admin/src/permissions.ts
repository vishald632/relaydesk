import type { Device } from "./types";
export type Access = { features?: Record<string, boolean>; active: boolean; ready?: boolean; role: string };
export function permissionReason(access: Access, feature: string, options: {device?: Device; control?: boolean; administrator?: boolean} = {}): string {
  if (access.ready === false) return "Checking your subscription and permissions…";
  if (!access.active) return "Subscription access is paused. Contact your provider.";
  if (access.features?.[feature] === false) return "This feature is not included in your assigned plan.";
  if (options.control && access.features?.remoteView === false) return "Remote viewing is not included in your assigned plan.";
  if (options.control && access.role === "viewer") return "Your role allows viewing only. Use View only.";
  if (options.control && options.device?.permissions?.canControl === false) return "Your device permission allows viewing only. Use View only.";
  if (options.administrator && access.role !== "administrator") return "An administrator must perform this action.";
  if (options.device && !options.device.online) return options.device.readiness?.serviceOnline ? "The service is online, but no desktop is connected." : "This device is offline. Wait for it to reconnect.";
  return "";
}
