import "./prepare-release-metadata.mjs";
import { mkdir, writeFile } from "node:fs/promises";
import {themeStyle} from "../worker/theme.js";
import { adminUiDefinition } from "../worker/pages.js";

// Compile the retained feature forms and session controller; no eval, injected
// script, or raw HTML is used by the browser. React owns the UI composition.
// Native video elements, editors, and operation-result containers stay stable
// across fleet refreshes so the established controller can update them safely.
const directory = new URL("../frontend/admin/src/generated/", import.meta.url);
await mkdir(directory, { recursive: true });
const voidTags = new Set(["input", "img", "br", "hr", "meta", "link", "source", "wbr"]);
const root = { tag: "fragment", attrs: {}, children: [] };
const stack = [root];
const tokens = adminUiDefinition.markup.match(/<!--[\s\S]*?-->|<[^>]*>|[^<]+/g) || [];
function decode(value) {
  return value.replace(/&(?:amp|lt|gt|quot|apos|nbsp|#\d+|#x[0-9a-f]+);/gi, (entity) => {
    const entities = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&nbsp;": "\u00a0" };
    if (entities[entity]) return entities[entity];
    return entity.startsWith("&#x") ? String.fromCodePoint(parseInt(entity.slice(3), 16)) : entity.startsWith("&#") ? String.fromCodePoint(parseInt(entity.slice(2), 10)) : entity;
  });
}
for (const token of tokens) {
  if (token.startsWith("<!--")) continue;
  if (token.startsWith("</")) {
    const tag = token.slice(2, -1).trim();
    if (stack.length < 2 || stack.at(-1).tag !== tag) throw new Error(`Unbalanced dashboard markup: ${tag}`);
    stack.pop();
  } else if (token.startsWith("<")) {
    const match = token.match(/^<([\w-]+)([\s\S]*?)\/?\s*>$/);
    if (!match) throw new Error("Invalid dashboard template element");
    const attrs = {};
    for (const attr of match[2].matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) attrs[attr[1]] = attr[2] === undefined && attr[3] === undefined && attr[4] === undefined ? true : decode(attr[2] ?? attr[3] ?? attr[4]);
    const node = { tag: match[1], attrs, children: [] };
    stack.at(-1).children.push(node);
    if (!voidTags.has(node.tag) && !token.endsWith("/>")) stack.push(node);
  } else if (token.trim()) stack.at(-1).children.push(decode(token));
}
if (stack.length !== 1) throw new Error("Unclosed dashboard markup");
const nodes = [];
function visit(node) { if (typeof node === "string") return; nodes.push(node); node.children.forEach(visit); }
visit(root);
const byId = (id) => nodes.find((node) => node.attrs.id === id);
const payload = {
  viewer: byId("deviceWorkspace"),
  sections: ["automationView", "securityView"].map(byId),
  dialogs: nodes.filter((node) => node.tag === "dialog"),
};
if (!payload.viewer || payload.sections.some((node) => !node)) throw new Error("Missing dashboard feature surface");
await writeFile(new URL("feature-tree.ts", directory), `// Generated from the versioned dashboard forms.\nimport type { FeatureNode } from '../types';\nexport const featureTree = ${JSON.stringify(payload)} as unknown as {viewer:FeatureNode;sections:FeatureNode[];dialogs:FeatureNode[]};\n`);
await writeFile(new URL("controller.ts", directory), `// Generated session controller. Type-checking remains in its executable regression harness.\n// @ts-nocheck\nexport function initializeController() {\n${adminUiDefinition.controller}\nreturn { request:api, refresh:loadOverview, setFleetQuery, refreshSecurity:loadSecurity, openAuditReport:openAuditOperation, endOwnSession:function(){state.autoConnect=false;closeRealtimeViewer();location.assign("/admin")}, select:selectDevice, navigate:setView, openViewer:openViewerWindow, notify:toast, repair:diagnoseRepair, resetVideo:resetDeviceVideo, restore:function(id){var d=state.disabledDevices.find(function(item){return item.id===id});if(d)return restoreDisabledDevice(d)}, disable:revoke, wake:wakeSelectedDevice, enroll:openEnroll, clearSelection:function(){if(!popupMode){state.selected=null;renderSelected();publishDashboard()}}, role:function(){return state.security&&state.security.current&&state.security.current.role||'viewer'} };\n}\n`);
await writeFile(new URL("feature-styles.css", directory), adminUiDefinition.styles);

await writeFile(new URL("theme.css",directory),themeStyle);
