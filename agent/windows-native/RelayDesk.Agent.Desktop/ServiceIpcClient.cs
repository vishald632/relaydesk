using System.IO.Pipes;
using System.Security.Cryptography;
using System.Text.Json;
using System.Threading.Channels;
using RelayDesk.Agent.Core;
using System.Runtime.InteropServices;

namespace RelayDesk.Agent.Desktop;

internal static class ServiceIpcClient
{
    private sealed record PendingUpdate(string Type, string Payload, string ResponseType, TaskCompletionSource<string> Completion);
    private static volatile bool _ready;
    public static bool Ready => _ready;
    public static bool PrivilegedReady { get; private set; }
    private static readonly Channel<PendingUpdate> Updates = Channel.CreateBounded<PendingUpdate>(new BoundedChannelOptions(8) { FullMode = BoundedChannelFullMode.Wait });

    public static async Task RequestUpdateAsync(UpdateManifest manifest, CancellationToken cancellationToken)
    {
        var pending = new PendingUpdate("desktop.install-update", JsonSerializer.Serialize(manifest, new JsonSerializerOptions(JsonSerializerDefaults.Web)), "service.update-accepted", new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously));
        if (!Updates.Writer.TryWrite(pending)) throw new InvalidOperationException("Another RelayDesk update is already being staged.");
        using var registration = cancellationToken.Register(() => pending.Completion.TrySetCanceled(cancellationToken));
        try { await pending.Completion.Task.WaitAsync(TimeSpan.FromMinutes(3), cancellationToken); }
        catch { pending.Completion.TrySetCanceled(); throw; }
    }

    public static Task<object> RequestCommandAsync(string commandId, CancellationToken token) => RequestOperationAsync(commandId, token, true);

    public static async Task<object> RequestOperationAsync(string operation, CancellationToken cancellationToken, bool serverCommand = false)
    {
        if (!Ready) throw new InvalidOperationException("The installed service is disconnected. Repair the installation and retry.");
        if (!serverCommand && operation is not ("flush-dns" or "repair-relaydesk")) throw new UnauthorizedAccessException("This service operation is not allowed.");
        var pending = new PendingUpdate(serverCommand ? "desktop.command" : "desktop.approved-operation", operation, "service.operation-result", new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously));
        if (!Updates.Writer.TryWrite(pending)) throw new InvalidOperationException("The service is busy; retry when the current operation finishes.");
        using var registration = cancellationToken.Register(() => pending.Completion.TrySetCanceled(cancellationToken));
        string response;
        try { response = await pending.Completion.Task.WaitAsync(TimeSpan.FromMinutes(3), cancellationToken); }
        catch { pending.Completion.TrySetCanceled(); throw; }
        using var document = JsonDocument.Parse(response);
        if (!document.RootElement.GetProperty("ok").GetBoolean()) throw new InvalidOperationException(document.RootElement.GetProperty("error").GetString());
        return document.RootElement.GetProperty("data").Clone();
    }

    public static async Task RunAsync(Action<string> log, CancellationToken cancellationToken)
    {
        while (!cancellationToken.IsCancellationRequested)
        {
            PendingUpdate? pending = null;
            var stage = "reading the service credential";
            try
            {
                var secretPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "RelayDesk", "service-ipc.secret");
                if (!File.Exists(secretPath))
                {
                    await Task.Delay(TimeSpan.FromSeconds(30), cancellationToken);
                    continue;
                }
                var secret = ProtectedData.Unprotect(await File.ReadAllBytesAsync(secretPath, cancellationToken), null, DataProtectionScope.LocalMachine);
                using var pipe = new NamedPipeClientStream(".", AgentIpcProtocol.PipeName, PipeDirection.InOut, PipeOptions.Asynchronous);
                stage = "connecting to the service pipe";
                await pipe.ConnectAsync(5_000, cancellationToken);
                stage = "verifying the installed service";
                if (!GetNamedPipeServerProcessId(pipe.SafePipeHandle, out var serverPid)) throw new UnauthorizedAccessException("Cannot verify the service process.");
                ServiceIdentityVerifier.Verify(serverPid);
                using var reader = new StreamReader(pipe, leaveOpen: true);
                using var writer = new StreamWriter(pipe, leaveOpen: true) { AutoFlush = true };
                await writer.WriteLineAsync(AgentIpcProtocol.Serialize(AgentIpcProtocol.Create("desktop.hello", $"session={Environment.ProcessId}", secret)));
                var ready = AgentIpcProtocol.Deserialize(await reader.ReadLineAsync(cancellationToken).AsTask().WaitAsync(TimeSpan.FromMinutes(3), cancellationToken) ?? string.Empty);
                if (ready is null || ready.Type != "service.ready" || !AgentIpcProtocol.Verify(ready, secret)) throw new UnauthorizedAccessException("Service IPC authentication failed.");
                _ready = ready.Payload is "health-update-approved-repairs" or "service-broker-v3";
                PrivilegedReady = ready.Payload == "service-broker-v3";
                log(PrivilegedReady ? "Authenticated service health channel connected. Privileged service broker is ready (SCM identity verified)." : "Authenticated service health channel connected. Service authority is not provisioned; run the elevated MSI installation helper.");
                while (!cancellationToken.IsCancellationRequested && pipe.IsConnected)
                {
                    pending = null;
                    var type = "desktop.heartbeat";
                    var payload = DateTimeOffset.UtcNow.ToString("O");
                    if (Updates.Reader.TryRead(out pending))
                    {
                        if (pending.Completion.Task.IsCompleted) continue;
                        type = pending.Type;
                        payload = pending.Payload;
                    }
                    await writer.WriteLineAsync(AgentIpcProtocol.Serialize(AgentIpcProtocol.Create(type, payload, secret)));
                    var acknowledgement = AgentIpcProtocol.Deserialize(await reader.ReadLineAsync(cancellationToken).AsTask().WaitAsync(TimeSpan.FromMinutes(3), cancellationToken) ?? string.Empty);
                    var expectedType = pending is null ? "service.ack" : pending.ResponseType;
                    if (acknowledgement is null || acknowledgement.Type != expectedType || !AgentIpcProtocol.Verify(acknowledgement, secret))
                    {
                        pending?.Completion.TrySetException(new InvalidOperationException("The elevated service rejected the update request."));
                        throw new UnauthorizedAccessException("Service IPC response authentication failed.");
                    }
                    pending?.Completion.TrySetResult(acknowledgement.Payload);
                    await Task.Delay(pending is null ? TimeSpan.FromSeconds(5) : TimeSpan.FromMilliseconds(250), cancellationToken);
                }
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) { _ready = false; PrivilegedReady = false; pending?.Completion.TrySetCanceled(cancellationToken); return; }
            catch (Exception error)
            {
                _ready = false; PrivilegedReady = false;
                pending?.Completion.TrySetException(error);
                log($"Service health channel unavailable while {stage}: {error.Message}");
                await Task.Delay(TimeSpan.FromSeconds(15), cancellationToken);
            }
        }
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetNamedPipeServerProcessId(Microsoft.Win32.SafeHandles.SafePipeHandle pipe, out uint serverProcessId);

}
