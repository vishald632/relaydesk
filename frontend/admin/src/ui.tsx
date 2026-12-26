import { Component, createElement, memo, type CSSProperties, type ReactNode, type ButtonHTMLAttributes } from "react";
import type { FeatureNode } from "./types";

export function Button({ className = "", children, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={`button ${className}`} {...props}>{children}</button>;
}
// A failed optional console chunk must leave navigation and retained viewer DOM alive.
export class ConsoleBoundary extends Component<{children:ReactNode},{failed:boolean}> {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  render(){return this.state.failed?<div className="inline-error" role="alert">This view could not load. Navigation remains available. <Button onClick={()=>location.reload()}>Reload dashboard</Button></div>:this.props.children;}
}
export function Status({ children, tone = "neutral" }: { children: ReactNode; tone?: string }) {
  return <span className={`state-badge ${tone}`}>{children}</span>;
}
export function Icon({ name, ...props }: { name: string; className?: string }) {
  const paths: Record<string, ReactNode> = {
    "owner-overview": <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
    "company-overview": <><path d="m3 10 9-7 9 7v10H3z"/><path d="M9 20v-7h6v7"/></>,
    customers: <><circle cx="9" cy="7" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 4a3 3 0 0 1 0 6M18 14a6 6 0 0 1 3 5v2"/></>,
    plans: <><path d="m12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5"/></>,
    subscriptions: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/></>,
    email: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 6 9 7 9-7"/></>,
    "company-settings": <><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/></>,
    settings: <><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/></>,
    operations: <><path d="M3 12h4l3-8 4 16 3-8h4"/></>,
    devices: <><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 21h8M12 16v5"/></>,
    sessions: <><path d="M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3"/><path d="m9 8 7 4-7 4z"/></>,
    recordings: <><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="12" cy="12" r="3"/></>,
    diagnostics: <><path d="M3 12h4l3-8 4 16 3-8h4"/></>,
    automation: <><path d="m13 2-8 12h6l-1 8 9-12h-6z"/></>,
    security: <><path d="m12 3 8 4v6c0 5-8 8-8 8s-8-3-8-8V7z"/><path d="m8 12 3 3 5-6"/></>,
    billing: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/></>,
    audit: <><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 7h6M9 12h6M9 17h4"/></>,
    search: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></>,
    close: <path d="m6 6 12 12M18 6 6 18"/>,
    refresh: <><path d="M20 8a8 8 0 1 0 1 7M20 3v5h-5"/></>,
    plus: <path d="M12 5v14M5 12h14"/>,
    download: <><path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/></>,
    menu: <path d="M4 6h16M4 12h16M4 18h16"/>,
    monitor: <><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></>,
  };
  return <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>{paths[name] ?? paths.devices}</svg>;
}
export function formatTime(value?: number): string {
  return value ? new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(value) : "Never";
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty-state"><Icon name="devices"/><strong>{title}</strong>{children && <p>{children}</p>}</div>;
}
const attrNames: Record<string, string> = { class: "className", for: "htmlFor", readonly: "readOnly", maxlength: "maxLength", minlength: "minLength", autocomplete: "autoComplete", autofocus: "autoFocus", autoplay: "autoPlay", playsinline: "playsInline", tabindex: "tabIndex", inputmode: "inputMode", spellcheck: "spellCheck", colspan: "colSpan", rowspan: "rowSpan" };
function nodeElement(node: FeatureNode | string, key: number): ReactNode {
  if (typeof node === "string") return node;
  const props: Record<string, unknown> = { key };
  for (const [name, value] of Object.entries(node.attrs)) {
    if (name === "selected") continue;
    if (name === "style") {
      const style: Record<string, string> = {};
      for (const part of String(value).split(";")) {
        const separator = part.indexOf(":"); if (separator < 0) continue;
        const property = part.slice(0, separator).trim().replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
        style[property] = part.slice(separator + 1).trim();
      }
      props.style = style as CSSProperties;
    } else props[name === "value" && ["input", "select", "textarea"].includes(node.tag) ? "defaultValue" : name === "checked" ? "defaultChecked" : attrNames[name] ?? name] = value;
  }
  if (node.tag === "textarea") {
    props.defaultValue = node.children.filter((child) => typeof child === "string").join("");
    return createElement(node.tag, props);
  }
  if (node.tag === "select") {
    const selected = node.children.find((child) => typeof child !== "string" && child.attrs.selected);
    if (selected && typeof selected !== "string") props.defaultValue = selected.attrs.value;
  }
  return createElement(node.tag, props, ...node.children.map(nodeElement));
}
// These stable boundaries host media, form inputs, and operation-result DOM.
// Fleet React renders must never replace an active video or reset unsaved forms.
export const FeatureSurface = memo(function FeatureSurface({ node }: { node: FeatureNode }) {
  return nodeElement(node, 0);
});
