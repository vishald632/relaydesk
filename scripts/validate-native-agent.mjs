import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const nativeRoot = resolve(root, "agent/windows-native");
const requiredFiles = [
  "Directory.Build.props",
  "RelayDesk.Agent.sln",
  "README.md",
  "build-release.ps1",
  "Build-RelayDeskTestMsi.ps1",
  "Install-RelayDeskMsi.ps1",
  "New-RelayDeskTestCertificate.ps1",
  "install-native-agent.ps1",
  "RelayDesk.Agent.Core/Contracts.cs",
  "RelayDesk.Agent.Core/NativeWarmStandbyState.cs",
  "RelayDesk.Agent.Core/IAgentTransport.cs",
  "RelayDesk.Agent.Core/RelayDeskApiClient.cs",
  "RelayDesk.Agent.Core/SecureConfigStore.cs",
  "RelayDesk.Agent.Core/AgentIpcProtocol.cs",
  "RelayDesk.Agent.Core/ConnectionSupervisor.cs",
  "RelayDesk.Agent.Core/AdaptiveQualityController.cs",
  "RelayDesk.Agent.Desktop/AgentRuntime.cs",
  "RelayDesk.Agent.Desktop/RelayDesk.Agent.Desktop.csproj",
  "RelayDesk.Agent.Desktop/AgentLifecycle.cs",
  "RelayDesk.Agent.Desktop/ConsentUi.cs",
  "RelayDesk.Agent.Desktop/DiagnosticsManager.cs",
  "RelayDesk.Agent.Desktop/NativeDesktop.cs",
  "RelayDesk.Agent.Desktop/Program.cs",
  "RelayDesk.Agent.Desktop/SecureUpdateInstaller.cs",
  "RelayDesk.Agent.Desktop/TrayApplicationContext.cs",
  "RelayDesk.Agent.Desktop/ServiceIpcClient.cs",
  "RelayDesk.Agent.Desktop/NativeMediaCapabilityProbe.cs",
  "RelayDesk.Agent.Desktop/NativeMediaPipeline.cs",
  "RelayDesk.Agent.Desktop/NativeDeviceReport.cs",
  "RelayDesk.Agent.Desktop/IDesktopCaptureSource.cs",
  "RelayDesk.Agent.Desktop/DxgiDesktopCaptureSource.cs",
  "RelayDesk.Agent.Desktop/WindowsGraphicsCaptureSource.cs",
  "RelayDesk.Agent.Desktop/CloudflareRealtimePublisher.cs",
  "RelayDesk.Agent.Watchdog/Program.cs",
  "RelayDesk.Agent.Watchdog/RelayDesk.Agent.Watchdog.csproj",
  "RelayDesk.Setup/Program.cs",
  "RelayDesk.Setup/RelayDesk.Setup.csproj",
  "RelayDesk.Agent.Service/HealthWorker.cs",
  "RelayDesk.Agent.Service/ServiceIpcSecretStore.cs",
  "RelayDesk.Agent.Service/ServiceIpcWorker.cs",
  "RelayDesk.Agent.Service/ServiceUpdateInstaller.cs",
  "RelayDesk.Agent.Service/DesktopSessionSupervisor.cs",
  "RelayDesk.Host.Viewer/RelayDesk.Host.Viewer.csproj",
  "RelayDesk.Host.Viewer/Program.cs",
  "RelayDesk.Host.Viewer/ViewerForm.cs",
  "release-gates.json",
  "test-windows-vm.ps1",
  "build-msi.ps1",
  "installer/RelayDesk.wxs",
];

const sources = new Map();
for (const filename of requiredFiles) {
  const source = await readFile(resolve(nativeRoot, filename), "utf8");
  assert.ok(source.length > 20, `${filename} is unexpectedly empty`);
  sources.set(filename, source);
}

const configStore = sources.get("RelayDesk.Agent.Core/SecureConfigStore.cs");
assert.match(configStore, /ProtectedData\.Protect/);
assert.match(configStore, /DataProtectionScope\.CurrentUser/);
assert.doesNotMatch(configStore, /DataProtectionScope\.LocalMachine/);

const runtime = sources.get("RelayDesk.Agent.Desktop/AgentRuntime.cs");
assert.match(runtime, /RequestApproval/);
assert.match(runtime, /Math\.Clamp\([^\n]+30/);
assert.match(runtime, /The local user has paused remote access/);
assert.match(runtime, /LocalConsentDeniedException/);
const declaredVersion=(await readFile(resolve(nativeRoot,"Directory.Build.props"),"utf8")).match(/<Version>(\d+\.\d+\.\d+)<\/Version>/)?.[1];
assert.ok(declaredVersion,"Declare the Windows agent version in Directory.Build.props");
assert.ok(runtime.includes('Version = "'+declaredVersion+'"'),"Agent runtime and project versions must match");
assert.match(runtime, /NativeDeviceReport\.Collect/);
assert.match(runtime, /CheckForUpdatesAsync/);
assert.match(runtime, /ServiceIpcClient\.RunAsync/);
assert.match(runtime, /StreamFrozen/);
assert.match(runtime, /AdaptiveQualityController/);
assert.match(runtime, /NativeMediaPipeline/);
assert.match(runtime, /NativeDesktop\.RestoreLocalInput\(\)/);

const nativeDesktop = sources.get("RelayDesk.Agent.Desktop/NativeDesktop.cs");
assert.match(nativeDesktop, /RestoreLocalInputAfterDelayAsync/);
assert.match(nativeDesktop, /public static void RestoreLocalInput\(\)/);

const connectionSupervisor = sources.get("RelayDesk.Agent.Core/ConnectionSupervisor.cs");
assert.match(connectionSupervisor, /ConnectionState/);
assert.match(connectionSupervisor, /StreamFrozen/);
assert.match(connectionSupervisor, /Random\.Shared/);
const adaptiveQuality = sources.get("RelayDesk.Agent.Core/AdaptiveQualityController.cs");
assert.match(adaptiveQuality, /QualityRecommendation/);
assert.match(adaptiveQuality, /constrained/);
assert.match(adaptiveQuality, /strong/);

const mediaProbe = sources.get("RelayDesk.Agent.Desktop/NativeMediaCapabilityProbe.cs");
assert.match(mediaProbe, /GraphicsCaptureSession\.IsSupported/);
assert.match(mediaProbe, /MFTEnumEx/);
assert.match(mediaProbe, /VideoFormatH264/);
assert.match(mediaProbe, /MftEnumFlagHardware/);
const graphicsCapture = sources.get("RelayDesk.Agent.Desktop/WindowsGraphicsCaptureSource.cs");
assert.match(graphicsCapture, /Direct3D11CaptureFramePool\.CreateFreeThreaded/);
assert.match(graphicsCapture, /CreateForMonitor/);
assert.match(graphicsCapture, /B8G8R8A8UIntNormalized/);
assert.match(graphicsCapture, /Math\.Clamp\(targetFps, 30, 60\)/);
const dxgiCapture = sources.get("RelayDesk.Agent.Desktop/DxgiDesktopCaptureSource.cs");
assert.match(dxgiCapture, /DuplicateOutput/);
assert.match(dxgiCapture, /AcquireNextFrame/);
assert.match(dxgiCapture, /Windows Graphics Capture fallback/);
assert.match(dxgiCapture, /ResultCode\.AccessLost/);
assert.match(dxgiCapture, /Math\.Clamp\(targetFps, 30, 60\)/);
assert.match(dxgiCapture, /CursorOverlay\.Draw/);
const nativePublisher = sources.get("RelayDesk.Agent.Desktop/CloudflareRealtimePublisher.cs");
assert.match(nativePublisher, /PreferredVideoCodec = _preferredCodec/);
assert.match(nativePublisher, /PublishNativeRealtimeAsync/);
assert.match(nativePublisher, /SetBitrate/);
assert.match(nativePublisher, /stun:stun\.cloudflare\.com:3478/);
assert.match(nativePublisher, /16_000_000/);
assert.match(nativePublisher, /\["constrained"\] = new\("constrained", 30, 960/);
assert.match(nativePublisher, /static desktop can produce no new encoded frames/);
assert.match(nativePublisher, /TryReportStatusAsync/);
assert.match(nativePublisher, /VideoSenderStats/);
assert.match(nativePublisher, /NativePublisherPolicy\.ConnectionHealthy/);
assert.match(nativePublisher, /SetBitrate\(100_000/);
const policy = await readFile(resolve(nativeRoot, "RelayDesk.Agent.Core/NativePublisherPolicy.cs"), "utf8");
assert.match(policy, /offeredExpiry\.Value > installedExpiry\.Value \+ 60_000/);
assert.match(sources.get("RelayDesk.Agent.Desktop/NativeMediaPipeline.cs"), /NativePublisherPolicy\.ShouldRefreshIce/);
assert.doesNotMatch(sources.get("RelayDesk.Agent.Desktop/NativeMediaPipeline.cs"), /state\.IceExpiresAt !=/);
assert.match(runtime, /RunHeartbeatLoopAsync/);
assert.match(runtime, /RunNativeMediaLoopAsync/);
assert.doesNotMatch(nativePublisher, /stopped submitting video frames/);
assert.doesNotMatch(nativePublisher, /bitrate < current\.Bitrate/);
const deviceReport = sources.get("RelayDesk.Agent.Desktop/NativeDeviceReport.cs");
assert.match(deviceReport, /GlobalMemoryStatusEx/);
assert.match(deviceReport, /AgentInventory/);
assert.match(deviceReport, /RelayDesk Agent Service/);
const desktopProject = sources.get("RelayDesk.Agent.Desktop/RelayDesk.Agent.Desktop.csproj");
assert.match(desktopProject, /<AllowUnsafeBlocks>true<\/AllowUnsafeBlocks>/);
assert.match(desktopProject, /Microsoft\.MixedReality\.WebRTC/);
assert.match(desktopProject, /Vortice\.Direct3D11.*3\.8\.3/);
const sessionSupervisor = sources.get("RelayDesk.Agent.Service/DesktopSessionSupervisor.cs");
assert.match(sessionSupervisor, /WTSEnumerateSessions/);
assert.match(sessionSupervisor, /WTSFreeMemory/);
assert.match(sessionSupervisor, /WTSQueryUserToken/);
assert.match(sessionSupervisor, /CreateProcessAsUser/);
assert.match(sessionSupervisor, /winsta0\\default/);
assert.match(sessionSupervisor, /IsLegacyPerUserWorker/);
assert.match(sessionSupervisor, /Stopping legacy per-user RelayDesk worker/);

const desktopProgram = sources.get("RelayDesk.Agent.Desktop/Program.cs");
assert.match(desktopProgram, /--service-child/);
assert.match(desktopProgram, /if \(!serviceChild\)/);

const diagnostics = sources.get("RelayDesk.Agent.Desktop/DiagnosticsManager.cs");
assert.match(diagnostics, /Diagnostics.*\.zip/);
assert.match(diagnostics, /Enrollment secrets and screen content are intentionally excluded/);
assert.doesNotMatch(diagnostics, /config\.dpapi.*CreateEntry|Secret/);

const updater = sources.get("RelayDesk.Agent.Desktop/SecureUpdateInstaller.cs");
assert.match(updater, /SHA256\.HashDataAsync/);
assert.match(updater, /WinVerifyTrust/);
assert.match(updater, /PublisherThumbprint/);
assert.match(updater, /FixedTimeEquals/);
assert.match(updater, /#pragma warning disable SYSLIB0057/);
assert.match(updater, /#pragma warning restore SYSLIB0057/);

const watchdog = sources.get("RelayDesk.Agent.Watchdog/Program.cs");
assert.match(watchdog, /RelayDesk\.Agent\.Desktop\.exe/);
assert.match(watchdog, /agent-exit-requested/);
assert.match(watchdog, /agent-update\.lock/);
assert.match(watchdog, /restarting/i);

const setup = sources.get("RelayDesk.Setup/Program.cs");
assert.match(setup, /RelayDesk\.Setup\.payload\.zip/);
assert.match(setup, /api\/install\/native\/redeem/);
assert.match(setup, /config\.dpapi/);
assert.match(setup, /CurrentVersion.*Uninstall.*RelayDesk/s);
assert.match(setup, /RelayDesk\.Agent\.Watchdog\.exe/);

const manifest = await readFile(resolve(nativeRoot, "RelayDesk.Agent.Desktop/app.manifest"), "utf8");
assert.match(manifest, /requestedExecutionLevel level="asInvoker" uiAccess="false"/);

const installer = sources.get("install-native-agent.ps1");
assert.match(installer, /HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run/);
assert.match(installer, /Continue with persistent remote-support installation/);
assert.match(installer, /RelayDesk\.Agent\.Watchdog/);
assert.match(installer, /CurrentVersion\\Uninstall\\RelayDesk/);
assert.doesNotMatch(installer, /WindowStyle\s+Hidden|hidden service/i);

const msiInstaller = sources.get("Install-RelayDeskMsi.ps1");
assert.match(msiInstaller, /Get-AuthenticodeSignature/);
assert.match(msiInstaller, /--import-config/);
assert.match(msiInstaller, /Set-Service -Name RelayDeskAgent -StartupType Automatic/);
assert.match(msiInstaller, /sc\.exe failure RelayDeskAgent/);
assert.match(msiInstaller, /Stop-LegacyRelayDeskInstall/);
assert.match(msiInstaller, /Remove-LegacyRelayDeskInstall/);
assert.match(msiInstaller, /Restore-LegacyRelayDeskInstall/);
assert.match(msiInstaller, /protected enrollment/);

const testMsiBuilder = sources.get("Build-RelayDeskTestMsi.ps1");
assert.match(testMsiBuilder, /DevelopmentTrustScope LocalMachine/);
assert.match(testMsiBuilder, /-BuildMsi/);
assert.match(testMsiBuilder, /Get-AuthenticodeSignature/);

const service = sources.get("RelayDesk.Agent.Service/HealthWorker.cs");
assert.match(service, /remoteControl = false/);
assert.match(service, /does not capture screens/);
assert.match(service, /desktopWorkerSupervised = true/);
assert.match(service, /rolling_back/);
assert.match(service, /TimeSpan\.FromMinutes\(5\)/);

const ipcProtocol = sources.get("RelayDesk.Agent.Core/AgentIpcProtocol.cs");
assert.match(ipcProtocol, /HMACSHA256\.HashData/);
assert.match(ipcProtocol, /FixedTimeEquals/);
assert.match(ipcProtocol, /MaximumClockSkew/);
const ipcService = sources.get("RelayDesk.Agent.Service/ServiceIpcWorker.cs");
assert.match(ipcService, /desktop\.hello/);
assert.match(ipcService, /desktop\.heartbeat/);
assert.match(ipcService, /desktop\.install-update/);
assert.match(ipcService, /fixed privileged command broker/);
const ipcClient = sources.get("RelayDesk.Agent.Desktop/ServiceIpcClient.cs");
assert.match(ipcClient, /service\.ready/);
assert.match(ipcClient, /service\.ack/);
assert.match(ipcClient, /service\.update-accepted/);
const serviceUpdater = sources.get("RelayDesk.Agent.Service/ServiceUpdateInstaller.cs");
assert.match(serviceUpdater, /SHA256\.HashDataAsync/);
assert.match(serviceUpdater, /WinVerifyTrust/);
assert.match(serviceUpdater, /PublisherThumbprint/);
assert.match(serviceUpdater, /--service-update/);

const buildProps = sources.get("Directory.Build.props");
assert.match(buildProps, /net10\.0-windows/);
assert.ok(buildProps.includes("<FileVersion>"+declaredVersion+".0</FileVersion>"),"Agent file and package versions must match");

const msiBuild = sources.get("build-msi.ps1");
assert.match(msiBuild, /CertificateThumbprint/);
assert.match(msiBuild, /AllowUnsignedTest/);
assert.match(msiBuild, /Set-RelayDeskAuthenticodeSignature/);
assert.match(msiBuild, /MSI payload validation failed/);
assert.match(msiBuild, /SignerCertificate/);
assert.match(msiBuild, /mrwebrtc\.dll/);
const releaseBuild = sources.get("build-release.ps1");
assert.match(releaseBuild, /DevelopmentSigning/);
assert.match(releaseBuild, /New-RelayDeskTestCertificate\.ps1/);
assert.match(releaseBuild, /productionEligible/);
assert.match(releaseBuild, /msi-payload/);
assert.match(releaseBuild, /allProductionGatesPassed/);
assert.match(releaseBuild, /microsoft\.mixedreality\.webrtc\\2\.0\.2/i);
assert.match(releaseBuild, /Included native WebRTC runtime/);
const testCertificate = sources.get("New-RelayDeskTestCertificate.ps1");
assert.match(testCertificate, /CodeSigningCert/);
assert.match(testCertificate, /KeyExportPolicy NonExportable/);
assert.match(testCertificate, /TrustedPublisher/);
assert.match(testCertificate, /productionEligible = \$false/);
const wix = sources.get("installer/RelayDesk.wxs");
assert.match(wix, /ServiceInstall/);
assert.match(wix, /MajorUpgrade/);
assert.match(wix, /AllowDowngrades="yes"/);
assert.match(wix, /NativeWebRtcDll/);

const transport = sources.get("RelayDesk.Agent.Core/IAgentTransport.cs");
assert.match(transport, /WebRtc/);
assert.match(transport, /HttpsPolling/);

const vmTest = sources.get("test-windows-vm.ps1");
assert.match(vmTest, /windows-10/);
assert.match(vmTest, /windows-11/);
assert.match(vmTest, /Get-AuthenticodeSignature/);

const hostProgram = sources.get("RelayDesk.Host.Viewer/Program.cs");
assert.match(hostProgram, /relaydesk/);
assert.match(hostProgram, /one-time RelayDesk launch ticket/);
const hostViewer = sources.get("RelayDesk.Host.Viewer/ViewerForm.cs");
assert.match(hostViewer, /RelayDesk-Launch/);
assert.match(hostViewer, /api\/native\/launch\/redeem/);
assert.match(hostViewer, /PictureBox/);
assert.match(hostViewer, /stream-config/);
assert.match(hostViewer, /privacy-screen/);
assert.match(hostViewer, /local-input/);
assert.match(hostViewer, /restoring privacy and local input/);
assert.doesNotMatch(wix, /Software\\Classes\\relaydesk/);
assert.doesNotMatch(wix, /RelayDesk\.Host\.Viewer\.exe/);
assert.match(wix, /SharedPayloadComponents/);



const serviceOperations = await readFile(new URL("../agent/windows-native/RelayDesk.Agent.Service/ServiceOperations.cs", import.meta.url), "utf8");
assert.match(serviceOperations, /"flush-dns" =>/);
assert.match(serviceOperations, /"repair-relaydesk" =>/);
assert.match(serviceOperations, /_ => throw new UnauthorizedAccessException/);
assert.match(serviceOperations, /CancelAfter\(TimeSpan.FromSeconds\(30\)\)/);
assert.match(ipcService, /GetNamedPipeClientProcessId/);
assert.match(ipcService, /client.MainModule\?\.FileName/);
assert.match(ipcClient, /public static bool Ready => _ready/);
assert.match(ipcClient, /service.operation-result/);

assert.match(ipcService, /NamedPipeServerStreamAcl.Create/);
assert.match(ipcService, /InteractiveSid/);
assert.match(ipcService, /NetworkSid/);
assert.match(ipcClient, /ServiceIdentityVerifier.Verify\(serverPid\)/);
assert.doesNotMatch(ipcClient, /OpenProcess|QueryFullProcessImageName/);
const serviceIdentity = await readFile(new URL("../agent/windows-native/RelayDesk.Agent.Desktop/ServiceIdentityVerifier.cs", import.meta.url), "utf8");
assert.match(serviceIdentity, /QueryServiceStatusEx/);
assert.match(serviceIdentity, /QueryServiceConfig/);
assert.match(serviceIdentity, /ServiceIdentityPolicy.Matches/);

const packaging = await readFile(new URL("../agent/windows-native/PackagingTools.ps1", import.meta.url), "utf8");
assert.match(packaging, /Conflicting shared dependency/);
assert.match(packaging, /Set-AuthenticodeSignature .*?-ErrorAction Stop/);
assert.match(packaging, /Get-AuthenticodeSignature .*?-ErrorAction Stop/);
assert.match(packaging, /verified.Status -ne 'Valid' -or .*actual -ne .*expected/);
assert.match(packaging, /MaxAttempts = 8/);
assert.match(packaging, /if \(-not \$locked\) \{ throw \}/);
assert.match(releaseBuild, /Set-RelayDeskAuthenticodeSignature/);
assert.match(packaging, /includedFrameworks/);
assert.match(packaging, /SharedPayloadComponents/);
assert.match(packaging, /component.SetAttribute\('Guid', '\*'\)/);
assert.match(releaseBuild, /PublishSingleFile=false/);
assert.match(releaseBuild, /Merge-RelayDeskPayloads/);
assert.match(releaseBuild, /packaging-report.json/);
assert.match(msiBuild, /New-RelayDeskPayloadFragment/);
assert.match(wix, /CompressionLevel="high"/);

assert.doesNotMatch(testCertificate, /EnhancedKeyUsageList\.ObjectId\.Value/);
assert.doesNotMatch(packaging, /^Set-StrictMode/m);

for (const project of ["RelayDesk.Agent.Service", "RelayDesk.Agent.Watchdog"]) {
  const definition = await readFile(new URL(`../agent/windows-native/${project}/${project}.csproj`, import.meta.url), "utf8");
  assert.match(definition, /FrameworkReference Include="Microsoft.WindowsDesktop.App.WindowsForms"/);
}

const liveSignal = await readFile(resolve(nativeRoot, "RelayDesk.Agent.Desktop/LiveSignalClient.cs"), "utf8");
assert.match(liveSignal, /ClientWebSocket/);
assert.match(liveSignal, /SetRequestHeader\("Authorization", "Bearer "/);
assert.match(runtime, /LiveSignalClient/);
assert.match(runtime, /_mediaWakeRequested/);
assert.match(nativePublisher, /usableCandidate/);
assert.match(nativePublisher, /stage=\{stage\} elapsedMs/);
assert.match(nativePublisher, /gatheringComplete \? "a=end-of-candidates/);

const standbyPolicy = await readFile(new URL("../agent/windows-native/RelayDesk.Agent.Core/NativeWarmStandbyState.cs", import.meta.url), "utf8");
assert.match(standbyPolicy, /lock \(_gate\)/);
assert.match(standbyPolicy, /now < _deadline/);
assert.match(nativePublisher, /_standby\.ExpireIfDue/);
assert.match(nativePublisher, /_statusGate\.WaitAsync/);

console.log("Native Windows agent source checks passed");
