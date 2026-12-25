import { build as viteBuild } from "vite";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const output = resolve(root, "dist/server");
const worker = resolve(root, "worker");
const agent = resolve(root, "agent/windows-node");
const realtimeAgent = resolve(root, "agent/windows-electron");
const adminUi = resolve(root, "dist/admin-ui");

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
for (const file of ["request-body.js", "event-history.js", "security-policy.js", "viewer-control.js", "product-enquiries.js", "subscription-reminder-state.js", "subscription-reminders.js", "company-setup.js", "email-delivery.js", "team-invitations.js", "invitation-page.js", "onboarding.js", "owner-console.js", "console-routing.js", "turn-credentials.js", "retention-cleanup.js", "csv-export.js", "release-qualification.js", "release-metadata.js", "quick-support.js", "test-billing.js", "razorpay.js", "online-billing.js"]) await cp(resolve(worker,file),resolve(output,file));
await cp(resolve(worker, "installer-package.js"), resolve(output, "installer-package.js"));
await cp(resolve(worker, "device-capabilities.js"), resolve(output, "device-capabilities.js"));
await viteBuild({ configFile: false, logLevel: "error", resolve: { alias: { crypto: resolve(root,"scripts/webcrypto-random.js") } }, build: { target:"es2022", outDir:output, emptyOutDir:false, minify:false, lib:{entry:resolve(worker,"password-hash.js"),formats:["es"],fileName:()=>"password-hash.js"} } });
await cp(resolve(worker, "bootstrap-page.js"), resolve(output,"bootstrap-page.js"));
await cp(resolve(worker, "account-email.js"), resolve(output,"account-email.js"));
await cp(resolve(worker, "account-pages.js"), resolve(output,"account-pages.js"));
await cp(resolve(worker, "trial-page.js"), resolve(output,"trial-page.js"));
await cp(resolve(worker, "welcome.js"), resolve(output, "welcome.js"));
await cp(resolve(worker, "reauth-ui.js"),resolve(output,"reauth-ui.js"));
await cp(resolve(worker, "mfa.js"), resolve(output,"mfa.js"));
await cp(resolve(worker, "mfa-pages.js"), resolve(output,"mfa-pages.js"));
await cp(resolve(worker, "auth-pages.js"), resolve(output,"auth-pages.js"));
await cp(resolve(worker, "index.js"), resolve(output, "index.js"));
await cp(resolve(worker, "sfu-errors.js"), resolve(output, "sfu-errors.js"));
await cp(resolve(worker, "plan-features.js"), resolve(output, "plan-features.js"));
await cp(resolve(worker, "theme.js"), resolve(output, "theme.js"));
await cp(resolve(worker, "saas.js"), resolve(output, "saas.js"));
await cp(resolve(worker, "product-site.js"), resolve(output, "product-site.js"));
await cp(resolve(worker, "pages.js"), resolve(output, "pages.js"));
await cp(resolve(worker, "viewer-layout.js"), resolve(output, "viewer-layout.js"));
await cp(resolve(worker, "repair-client.js"), resolve(output, "repair-client.js"));
await cp(resolve(worker, "viewer-lifecycle.js"), resolve(output, "viewer-lifecycle.js"));
await cp(resolve(worker, "operation-reports.js"), resolve(output, "operation-reports.js"));
for (const file of ["transfer-client.js", "transfer-filenames.js", "clipboard-client.js"]) await cp(resolve(worker,file),resolve(output,file));
await cp(resolve(worker, "recording-client.js"), resolve(output, "recording-client.js"));
for(const file of ["live-input.js","live-input-client.js","input-hub.js"])await cp(resolve(worker,file),resolve(output,file));
await cp(resolve(worker, "signal-hub.js"), resolve(output, "signal-hub.js"));

const assets = {
  agentScript: await readFile(resolve(agent, "relaydesk-agent.js"), "utf8"),
  configExample: await readFile(resolve(agent, "config.example.json"), "utf8"),
  agentReadme: await readFile(resolve(agent, "README.md"), "utf8"),
  installScript: await readFile(resolve(agent, "install-relaydesk.ps1"), "utf8"),
  realtimePackage: await readFile(resolve(realtimeAgent, "package.json"), "utf8"),
  realtimeMain: await readFile(resolve(realtimeAgent, "main.cjs"), "utf8"),
  realtimePreload: await readFile(resolve(realtimeAgent, "preload.cjs"), "utf8"),
  realtimeRenderer: await readFile(resolve(realtimeAgent, "renderer.html"), "utf8"),
};

await writeFile(
  resolve(output, "agent-assets.js"),
  Object.entries(assets)
    .map(([name, value]) => `export const ${name} = ${JSON.stringify(value)};`)
    .join("\n") + "\n",
);

const adminAssets = {};
async function embedDirectory(directory, prefix = "") {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolute = resolve(directory, entry.name);
    if (entry.isDirectory()) await embedDirectory(absolute, relative);
    else if (!entry.name.endsWith(".map")) {
      const extension = entry.name.split(".").pop();
      const contentType = extension === "js" ? "text/javascript; charset=utf-8"
        : extension === "css" ? "text/css; charset=utf-8"
          : extension === "svg" ? "image/svg+xml"
            : "application/octet-stream";
      adminAssets[`/console-assets/${relative}`] = { contentType, body: await readFile(absolute, "utf8") };
    }
  }
}
await embedDirectory(adminUi);
const adminIndex = await readFile(resolve(adminUi, "index.html"), "utf8");
adminAssets["/console"] = { contentType: "text/html; charset=utf-8", body: adminIndex };
adminAssets["/console/"] = adminAssets["/console"];
adminAssets["/admin"] = adminAssets["/console"];
await writeFile(resolve(output, "admin-ui-assets.js"), `export const adminUiAssets = ${JSON.stringify(adminAssets)};\n`);
