using System.IO.Pipes;
using System.Text.Json;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using RelayDesk.Agent.Core;

namespace RelayDesk.Agent.Service;

internal sealed class ServiceIpcWorker(ILogger<ServiceIpcWorker> logger) : BackgroundService
{
    private readonly byte[] _secret = ServiceIpcSecretStore.LoadOrCreate();

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        logger.LogInformation("Authenticated RelayDesk service IPC is ready for desktop health messages. The fixed privileged command broker requires server authorization.");
        using var slots = new SemaphoreSlim(8, 8);
        var clients = new System.Collections.Concurrent.ConcurrentDictionary<int, Task>();
        var sequence = 0;
        try {
            while (!stoppingToken.IsCancellationRequested) {
                await slots.WaitAsync(stoppingToken);
                var pipe = CreateDesktopPipe();
                try { await pipe.WaitForConnectionAsync(stoppingToken); }
                catch { pipe.Dispose(); slots.Release(); throw; }
                var id = ++sequence;
                clients[id] = ServeAsync(pipe, slots, stoppingToken);
                foreach (var done in clients.Where(x => x.Value.IsCompleted)) clients.TryRemove(done.Key, out _);
            }
        } catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { }
        finally { await Task.WhenAll(clients.Values); }
    }

    private async Task ServeAsync(NamedPipeServerStream pipe, SemaphoreSlim slots, CancellationToken token)
    {
        try { using (pipe) await HandleClientAsync(pipe, token); }
        catch (OperationCanceledException) when (token.IsCancellationRequested) { }
        catch (Exception error) { logger.LogWarning(error, "Desktop IPC disconnected or rejected."); }
        finally { slots.Release(); }
    }

    private static async Task<string> ReadBoundedLineAsync(StreamReader reader, TimeSpan timeout, CancellationToken token)
    {
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(token); deadline.CancelAfter(timeout);
        var text = new System.Text.StringBuilder(); var buffer = new char[1];
        while (await reader.ReadAsync(buffer.AsMemory(), deadline.Token) > 0) {
            if (buffer[0] == '\n') return text.ToString().TrimEnd('\r');
            if (text.Length >= 65536) throw new InvalidDataException("IPC message is too large.");
            text.Append(buffer[0]);
        }
        throw new EndOfStreamException();
    }

    private static NamedPipeServerStream CreateDesktopPipe()
    {
        var security = new PipeSecurity();
        security.SetAccessRuleProtection(true, false);
        security.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.NetworkSid, null), PipeAccessRights.FullControl, AccessControlType.Deny));
        foreach (var sid in new[] { WellKnownSidType.LocalSystemSid, WellKnownSidType.BuiltinAdministratorsSid })
            security.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(sid, null), PipeAccessRights.FullControl, AccessControlType.Allow));
        security.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.InteractiveSid, null), PipeAccessRights.ReadWrite, AccessControlType.Allow));
        return NamedPipeServerStreamAcl.Create(AgentIpcProtocol.PipeName, PipeDirection.InOut, 8, PipeTransmissionMode.Byte, PipeOptions.Asynchronous, 0, 0, security);
    }

    private async Task HandleClientAsync(Stream stream, CancellationToken cancellationToken)
    {
        if (stream is not NamedPipeServerStream pipe || !GetNamedPipeClientProcessId(pipe.SafePipeHandle, out var pid))
            throw new UnauthorizedAccessException("Cannot verify the installed desktop worker.");
        using var client = Process.GetProcessById(checked((int)pid));
        var expected = Path.Combine(AppContext.BaseDirectory, "RelayDesk.Agent.Desktop.exe");
        if (!string.Equals(client.MainModule?.FileName, expected, StringComparison.OrdinalIgnoreCase))
            throw new UnauthorizedAccessException("Only the installed desktop worker may use service IPC.");
        using var reader = new StreamReader(stream, leaveOpen: true);
        using var writer = new StreamWriter(stream, leaveOpen: true) { AutoFlush = true };
        var usedNonces = new HashSet<string>(StringComparer.Ordinal);
        var hello = AgentIpcProtocol.Deserialize(await ReadBoundedLineAsync(reader, TimeSpan.FromSeconds(10), cancellationToken))
            ?? throw new InvalidDataException("The IPC hello message was invalid.");
        if (hello.Type != "desktop.hello" || !AgentIpcProtocol.Verify(hello, _secret, usedNonces))
            throw new UnauthorizedAccessException("The desktop helper did not pass IPC authentication.");

        await writer.WriteLineAsync(AgentIpcProtocol.Serialize(AgentIpcProtocol.Create("service.ready", File.Exists(ServiceEnrollment.FilePath) ? "service-broker-v3" : "health-update-approved-repairs", _secret)));
        while (!cancellationToken.IsCancellationRequested && stream.CanRead)
        {
            if (usedNonces.Count >= 4096) return;
            var line = await ReadBoundedLineAsync(reader, TimeSpan.FromSeconds(45), cancellationToken);
            if (line is null) break;
            var message = AgentIpcProtocol.Deserialize(line);
            if (message is null || !AgentIpcProtocol.Verify(message, _secret, usedNonces))
                throw new UnauthorizedAccessException("The IPC message failed authentication.");
            if (message.Type == "desktop.heartbeat")
            {
                ServiceUpdateInstaller.WriteDesktopHeartbeat();
                await writer.WriteLineAsync(AgentIpcProtocol.Serialize(AgentIpcProtocol.Create("service.ack", message.Payload, _secret)));
                continue;
            }
            if (message.Type == "desktop.install-update")
            {
                var manifest = JsonSerializer.Deserialize<UpdateManifest>(message.Payload, new JsonSerializerOptions(JsonSerializerDefaults.Web))
                    ?? throw new InvalidDataException("The update manifest was empty.");
                var setupPath = await ServiceUpdateInstaller.StageAsync(manifest, logger, cancellationToken);
                await writer.WriteLineAsync(AgentIpcProtocol.Serialize(AgentIpcProtocol.Create("service.update-accepted", manifest.Version ?? "", _secret)));
                ServiceUpdateInstaller.Launch(setupPath);
                continue;
            }
            if (message.Type == "desktop.command")
            {
                object answer;
                try { answer = new { ok = true, data = await ServiceCommandBroker.ExecuteAsync(message.Payload, client.SessionId, cancellationToken) }; }
                catch (Exception error) when (!cancellationToken.IsCancellationRequested) { answer = new { ok = false, error = error.Message }; }
                await writer.WriteLineAsync(AgentIpcProtocol.Serialize(AgentIpcProtocol.Create("service.operation-result", JsonSerializer.Serialize(answer), _secret)));
                continue;
            }
            if (message.Type == "desktop.approved-operation")
            {
                object result;
                try { result = new { ok = true, data = await ServiceOperations.RunAsync(message.Payload, cancellationToken) }; }
                catch (Exception error) when (!cancellationToken.IsCancellationRequested) { result = new { ok = false, error = error.Message }; }
                await writer.WriteLineAsync(AgentIpcProtocol.Serialize(AgentIpcProtocol.Create("service.operation-result", JsonSerializer.Serialize(result), _secret)));
                continue;
            }
            throw new UnauthorizedAccessException("The IPC message type is not allowed.");
        }
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetNamedPipeClientProcessId(Microsoft.Win32.SafeHandles.SafePipeHandle pipe, out uint clientProcessId);
}
