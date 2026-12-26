import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../frontend/admin/src/App";
import { ConnectionEventDetails } from "../frontend/admin/src/ConnectionEventDetails";
import type { ConnectionEvent } from "../frontend/admin/src/types";
import type { DashboardSnapshot } from "../frontend/admin/src/types";
import { FeatureSurface } from "../frontend/admin/src/ui";
export function renderDashboard(snapshot: DashboardSnapshot, popup = false) { return renderToStaticMarkup(<App popup={popup} initialSnapshot={snapshot}/>); }
export function renderSelect() { return renderToStaticMarkup(<FeatureSurface node={{ tag: "select", attrs: { id: "qualitySelect" }, children: [{ tag: "option", attrs: { value: "auto", selected: true }, children: ["Automatic quality"] }, { tag: "option", attrs: { value: "sharp" }, children: ["Sharp text"] }] }}/>); }

export function renderEventDetails(event: ConnectionEvent) { return renderToStaticMarkup(<ConnectionEventDetails event={event}/>); }

import { DeviceReadiness } from "../frontend/admin/src/DeviceReadiness";
import type { Device } from "../frontend/admin/src/types";
export function renderReadiness(device: Device, role: string) { return renderToStaticMarkup(<DeviceReadiness device={device} role={role} controller={null}/>); }

export {permissionReason} from "../frontend/admin/src/permissions";

import { DeviceDrawer } from "../frontend/admin/src/DeviceDrawer";
import type {DashboardController} from "../frontend/admin/src/types";
export function renderRepairDrawer(device: Device, features: Record<string,boolean>, role="administrator") {
  const controller={repair:async()=>{},resetVideo:async()=>{}} as DashboardController;
  return renderToStaticMarkup(<DeviceDrawer device={device} controller={controller} role={role} features={features} permissionsReady subscriptionActive/>);
}

import { DeviceAnalytics, DeviceResourceSummary, FleetAnalyticsSummary, type FleetReport } from "../frontend/admin/src/FleetAnalytics";
export function renderDeviceAnalytics(report:FleetReport,deviceId:string){return renderToStaticMarkup(<DeviceAnalytics report={report} error="" deviceId={deviceId}/>);}
export function renderResourceSummary(report:FleetReport,deviceId:string){return renderToStaticMarkup(<DeviceResourceSummary report={report} device={report.devices.find(d=>d.id===deviceId)}/>);}
export function renderFleetAnalyticsSummary(report:FleetReport){return renderToStaticMarkup(<FleetAnalyticsSummary report={report} error="" onRefresh={()=>{}}/>);}
