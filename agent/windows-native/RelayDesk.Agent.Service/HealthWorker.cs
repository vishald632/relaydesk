using RelayDesk.Agent.Core;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Diagnostics;
using System.Reflection;

namespace RelayDesk.Agent.Service;

internal sealed class HealthWorker(ILogger<HealthWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var directory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "RelayDesk");
        Directory.CreateDirectory(directory);
        var statusPath = Path.Combine(directory, "service-status.json");
        logger.LogInformation("RelayDesk service started. It supervises the signed per-user desktop worker but does not capture screens. Privileged actions use the fixed authenticated broker.");

        while (!stoppingToken.IsCancellationRequested)
        {
            var updateState = await CheckPendingUpdateAsync(stoppingToken);
            var status = JsonSerializer.Serialize(new
            {
                state = "ready",
                role = "health-update-and-desktop-supervisor",
                remoteControl = false,
                desktopWorkerSupervised = true,
                update = updateState,
                updatedAt = DateTimeOffset.UtcNow,
            }, new JsonSerializerOptions(JsonSerializerDefaults.Web) { WriteIndented = true });
            var temporaryPath = statusPath + ".new";
            await File.WriteAllTextAsync(temporaryPath, status, stoppingToken);
            File.Move(temporaryPath, statusPath, true);
            try {
                if (File.Exists(ServiceEnrollment.FilePath)) {
                    var enrollment = ServiceEnrollment.Load();
                    using var http = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false }) { BaseAddress = new Uri(enrollment.Config.ServerUrl), Timeout = TimeSpan.FromSeconds(8) };
                    http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", enrollment.Config.Secret);
                    using var report = await http.PostAsJsonAsync("/api/agent/service/status?agentId=" + Uri.EscapeDataString(enrollment.Config.AgentId), new { desktopSession = DesktopSessionSupervisor.HasActiveDesktopSession(), privilegedReady = true, version = Assembly.GetExecutingAssembly().GetName().Version?.ToString(3) }, stoppingToken);
                    report.EnsureSuccessStatusCode();
                }
            } catch (Exception error) when (!stoppingToken.IsCancellationRequested) { logger.LogWarning("Service readiness report failed: {Message}", error.Message); }
            await Task.Delay(TimeSpan.FromSeconds(10), stoppingToken);
        }
    }

    private async Task<object?> CheckPendingUpdateAsync(CancellationToken cancellationToken)
    {
        if (!File.Exists(ServiceUpdateInstaller.PendingPath)) return null;
        try
        {
            var pending = JsonSerializer.Deserialize<ServiceUpdateInstaller.UpdatePending>(await File.ReadAllTextAsync(ServiceUpdateInstaller.PendingPath, cancellationToken), ServiceUpdateInstaller.JsonOptions);
            if (pending is null) return null;
            var runningVersion = Assembly.GetExecutingAssembly().GetName().Version?.ToString(3) ?? "0.0.0";
            var age = DateTimeOffset.UtcNow - pending.StartedAt;
            if (pending.State == "rolling_back" && runningVersion == pending.CurrentVersion)
            {
                var rolledBack = new { state = "rolled_back", version = runningVersion, attemptId = pending.AttemptId, message = $"Update {pending.TargetVersion} failed its health check; version {runningVersion} was restored.", updatedAt = DateTimeOffset.UtcNow };
                await ServiceUpdateInstaller.AtomicWriteAsync(ServiceUpdateInstaller.StatusPath, rolledBack, cancellationToken);
                File.Delete(ServiceUpdateInstaller.PendingPath);
                return rolledBack;
            }
            var heartbeatFresh = false;
            if (File.Exists(ServiceUpdateInstaller.HeartbeatPath))
            {
                using var document = JsonDocument.Parse(await File.ReadAllTextAsync(ServiceUpdateInstaller.HeartbeatPath, cancellationToken));
                heartbeatFresh = document.RootElement.TryGetProperty("updatedAt", out var value) && value.TryGetDateTimeOffset(out var timestamp) && timestamp > pending.StartedAt;
            }
            if (runningVersion == pending.TargetVersion && heartbeatFresh)
            {
                var healthy = new { state = "healthy", version = runningVersion, attemptId = pending.AttemptId, updatedAt = DateTimeOffset.UtcNow };
                await ServiceUpdateInstaller.AtomicWriteAsync(ServiceUpdateInstaller.StatusPath, healthy, cancellationToken);
                File.Delete(ServiceUpdateInstaller.PendingPath);
                return healthy;
            }
            if (age < TimeSpan.FromMinutes(5)) return new { state = "verifying", version = pending.TargetVersion, attemptId = pending.AttemptId, updatedAt = DateTimeOffset.UtcNow };
            if (runningVersion == pending.TargetVersion && !DesktopSessionSupervisor.HasActiveDesktopSession())
                return new { state = "awaiting_desktop", version = pending.TargetVersion, attemptId = pending.AttemptId, updatedAt = DateTimeOffset.UtcNow };
            if (string.IsNullOrWhiteSpace(pending.RollbackPath) || !File.Exists(pending.RollbackPath))
            {
                var failed = new { state = "failed", version = pending.TargetVersion, attemptId = pending.AttemptId, message = "The updated desktop worker did not become healthy and no rollback package was available.", updatedAt = DateTimeOffset.UtcNow };
                await ServiceUpdateInstaller.AtomicWriteAsync(ServiceUpdateInstaller.StatusPath, failed, cancellationToken);
                File.Delete(ServiceUpdateInstaller.PendingPath);
                return failed;
            }
            var rollingBack = pending with { State = "rolling_back" };
            await ServiceUpdateInstaller.AtomicWriteAsync(ServiceUpdateInstaller.PendingPath, rollingBack, cancellationToken);
            await ServiceUpdateInstaller.AtomicWriteAsync(ServiceUpdateInstaller.StatusPath, new { state = "rolling_back", version = pending.CurrentVersion, attemptId = pending.AttemptId, updatedAt = DateTimeOffset.UtcNow }, cancellationToken);
            Process.Start(new ProcessStartInfo(pending.RollbackPath, "--upgrade --service-update --rollback") { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Path.GetDirectoryName(pending.RollbackPath)! });
            logger.LogError("RelayDesk update {TargetVersion} failed its health check. Rollback to {Version} was started.", pending.TargetVersion, pending.CurrentVersion);
            return new { state = "rolling_back", version = pending.CurrentVersion, attemptId = pending.AttemptId };
        }
        catch (Exception error)
        {
            logger.LogWarning(error, "RelayDesk could not evaluate the pending update health check.");
            return new { state = "failed", message = error.Message };
        }
    }
}
