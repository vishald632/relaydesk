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
