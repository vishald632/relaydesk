import type { Overview } from "./types";

let lastUserActivity = Date.now();
if (typeof window !== "undefined") for (const event of ["pointerdown", "keydown"]) {
  window.addEventListener(event, () => { lastUserActivity = Date.now(); }, { passive: true });
}

async function parse(response: Response): Promise<unknown> {
  const type = response.headers.get("content-type") ?? "";
  return type.includes("application/json") ? response.json() : response.text();
}

export async function openSecuritySession(): Promise<void> {
  let code = "";
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await fetch("/api/security/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    });
    const data = await parse(response) as { twoFactorRequired?: boolean; error?: string };
    if (response.ok) return;
    if (response.status === 428 && data.twoFactorRequired) {
      code = window.prompt("Enter the six-digit code from your authenticator app:") ?? "";
      if (!code) throw new Error("Two-factor verification was cancelled.");
      continue;
    }
    if (response.status === 401) {
      window.location.assign("/login");
      throw new Error("Sign in required.");
    }
    throw new Error(data.error || "Security verification failed.");
  }
  throw new Error("The authenticator code was not accepted.");
}

export async function loadOverview(signal?: AbortSignal): Promise<Overview> {
  const headers: Record<string, string> = Date.now() - lastUserActivity < 30_000 ? { "x-relaydesk-user-active": "1" } : {};
  const response = await fetch("/api/admin/overview", { signal, headers });
  const data = await parse(response) as Overview & { error?: string };
  if (response.status === 401) {
    window.location.assign("/login");
    throw new Error("Your RelayDesk session ended. Sign in again.");
  }
  if (!response.ok) throw new Error(data.error || "RelayDesk could not load the fleet.");
  return data;
}

export async function createNativeLaunch(deviceId: string, viewOnly = false): Promise<string> {
  const response = await fetch(`/api/admin/devices/${encodeURIComponent(deviceId)}/native-launch`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-relaydesk-user-active": "1" },
    body: JSON.stringify({ viewOnly }),
  });
  const data = await parse(response) as { uri?: string; error?: string };
  if (!response.ok || !data.uri) throw new Error(data.error || "RelayDesk could not launch the Windows viewer.");
  return data.uri;
}
