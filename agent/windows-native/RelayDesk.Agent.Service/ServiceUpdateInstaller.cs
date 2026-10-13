using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text.Json;
using System.Text.RegularExpressions;
using RelayDesk.Agent.Core;

namespace RelayDesk.Agent.Service;

internal static partial class ServiceUpdateInstaller
{
    private static readonly string DataDirectory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "RelayDesk");
    private static readonly string UpdateDirectory = Path.Combine(DataDirectory, "updates");
    internal static string PendingPath => Path.Combine(DataDirectory, "update-pending.json");
    internal static string StatusPath => Path.Combine(DataDirectory, "update-status.json");
    internal static string HeartbeatPath => Path.Combine(DataDirectory, "desktop-heartbeat.json");

    public static void WriteDesktopHeartbeat()
    {
        Directory.CreateDirectory(DataDirectory);
        File.WriteAllText(HeartbeatPath, JsonSerializer.Serialize(new { updatedAt = DateTimeOffset.UtcNow }, JsonOptions));
    }

    private static readonly SemaphoreSlim UpdateGate = new(1, 1);
    public static async Task<string> StageAsync(UpdateManifest manifest, ILogger logger, CancellationToken cancellationToken)
    {
        await UpdateGate.WaitAsync(cancellationToken);
        try {
            if (File.Exists(PendingPath) && DateTime.UtcNow - File.GetLastWriteTimeUtc(PendingPath) < TimeSpan.FromMinutes(15)) throw new InvalidOperationException("An update is already being installed or verified.");
            return await StageCoreAsync(manifest, logger, cancellationToken);
        } finally { UpdateGate.Release(); }
    }

    private static async Task<string> StageCoreAsync(UpdateManifest manifest, ILogger logger, CancellationToken cancellationToken)
    {
        if (!manifest.Automatic || string.IsNullOrWhiteSpace(manifest.AttemptId) || !VersionPattern().IsMatch(manifest.Version ?? ""))
            throw new InvalidDataException("The automatic update manifest is incomplete.");
        var authority = ServiceEnrollment.Load();
        var currentVersion = System.Reflection.Assembly.GetExecutingAssembly().GetName().Version?.ToString(3) ?? "0.0.0";
        using var api = new RelayDeskApiClient(authority.Config);
        var offered = await api.GetUpdateManifestAsync(currentVersion, cancellationToken);
        if (offered is null || !offered.Automatic || offered.Version != manifest.Version || offered.AttemptId != manifest.AttemptId || offered.Sha256 != manifest.Sha256 || offered.PublisherThumbprint != manifest.PublisherThumbprint)
            throw new UnauthorizedAccessException("The enrolled server did not authorize this update offer.");
        if (!Version.TryParse(manifest.Version, out var targetVersion) || targetVersion <= Version.Parse(currentVersion)) throw new InvalidDataException("Automatic updates cannot downgrade the installed service.");
        manifest = offered;
        Directory.CreateDirectory(UpdateDirectory);
        var setupPath = Path.Combine(UpdateDirectory, $"RelayDesk-Setup-{manifest.Version}.exe");
        await DownloadAndVerifyAsync(manifest.DownloadUrl, setupPath, manifest.Sha256, manifest.PublisherThumbprint, cancellationToken);
        string? rollbackPath = null;
        if (VersionPattern().IsMatch(manifest.RollbackVersion ?? "") && !string.IsNullOrWhiteSpace(manifest.RollbackDownloadUrl))
        {
            rollbackPath = Path.Combine(UpdateDirectory, $"RelayDesk-Setup-{manifest.RollbackVersion}.exe");
            await DownloadAndVerifyAsync(manifest.RollbackDownloadUrl, rollbackPath, manifest.RollbackSha256, manifest.RollbackPublisherThumbprint, cancellationToken);
        }
        var pending = new UpdatePending(manifest.AttemptId!, manifest.CurrentVersion, manifest.Version!, setupPath, rollbackPath, DateTimeOffset.UtcNow, "installing");
        if (File.Exists(HeartbeatPath)) File.Delete(HeartbeatPath);
        await AtomicWriteAsync(PendingPath, pending, cancellationToken);
        await AtomicWriteAsync(StatusPath, new { state = "installing", version = manifest.Version, attemptId = manifest.AttemptId, updatedAt = DateTimeOffset.UtcNow }, cancellationToken);
        logger.LogInformation("Verified RelayDesk update {Version} is staged for installation by the protected service.", manifest.Version);
        return setupPath;
    }

    public static void Launch(string setupPath) =>
        _ = Process.Start(new ProcessStartInfo(setupPath, "--upgrade --service-update --source automatic") { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = UpdateDirectory })
            ?? throw new InvalidOperationException("Windows did not start the verified RelayDesk update.");

    private static async Task DownloadAndVerifyAsync(string? address, string destination, string? expectedHash, string? expectedPublisher, CancellationToken cancellationToken)
    {
        if (!Uri.TryCreate(address, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps) throw new InvalidDataException("The update download URL is not secure.");
        if (!Regex.IsMatch(expectedHash ?? "", "^[a-fA-F0-9]{64}$")) throw new InvalidDataException("The update hash is invalid.");
        if (!Regex.IsMatch(expectedPublisher ?? "", "^[a-fA-F0-9]{40,128}$")) throw new InvalidDataException("The publisher identity is invalid.");
        var authority = ServiceEnrollment.Load();
        if (string.IsNullOrWhiteSpace(authority.PublisherThumbprint) || !string.Equals(expectedPublisher, authority.PublisherThumbprint, StringComparison.OrdinalIgnoreCase))
            throw new UnauthorizedAccessException("The update publisher is not pinned by this installation. Install a trusted release locally to change publisher.");
        if (uri.GetLeftPart(UriPartial.Authority) != new Uri(authority.Config.ServerUrl).GetLeftPart(UriPartial.Authority))
            throw new UnauthorizedAccessException("Updates must come from the enrolled server origin.");
        var temporary = destination + ".download";
        using var client = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false }) { Timeout = TimeSpan.FromMinutes(12) };
        await using (var input = await client.GetStreamAsync(uri, cancellationToken))
        await using (var output = new FileStream(temporary, FileMode.Create, FileAccess.Write, FileShare.None))
            await input.CopyToAsync(output, cancellationToken);
        string actualHash;
        await using (var hashInput = File.OpenRead(temporary)) actualHash = Convert.ToHexString(await SHA256.HashDataAsync(hashInput, cancellationToken));
        if (!CryptographicOperations.FixedTimeEquals(Convert.FromHexString(actualHash), Convert.FromHexString(expectedHash!))) { File.Delete(temporary); throw new InvalidDataException("The downloaded update hash does not match the release."); }
        if (!HasValidSignature(temporary, expectedPublisher!)) { File.Delete(temporary); throw new InvalidDataException("The update is not signed by the approved RelayDesk publisher."); }
        File.Move(temporary, destination, true);
    }

    private static bool HasValidSignature(string path, string expectedPublisher)
    {
        var fileInfo = new WinTrustFileInfo(path);
        var pointer = Marshal.AllocHGlobal(Marshal.SizeOf(fileInfo));
        try
        {
            Marshal.StructureToPtr(fileInfo, pointer, false);
            var trustData = new WinTrustData(pointer);
            if (WinVerifyTrust(IntPtr.Zero, WINTRUST_ACTION_GENERIC_VERIFY_V2, ref trustData) != 0) return false;
        }
        finally
        {
            Marshal.DestroyStructure(pointer, typeof(WinTrustFileInfo));
            Marshal.FreeHGlobal(pointer);
        }
#pragma warning disable SYSLIB0057
        using var certificate = new X509Certificate2(X509Certificate.CreateFromSignedFile(path));
#pragma warning restore SYSLIB0057
        return string.Equals(certificate.Thumbprint?.Replace(" ", ""), expectedPublisher.Replace(" ", ""), StringComparison.OrdinalIgnoreCase);
    }

    internal static async Task AtomicWriteAsync<T>(string path, T value, CancellationToken cancellationToken)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var temporary = path + ".new";
        await File.WriteAllTextAsync(temporary, JsonSerializer.Serialize(value, JsonOptions), cancellationToken);
        File.Move(temporary, path, true);
    }

    internal static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web) { WriteIndented = true };
    internal sealed record UpdatePending(string AttemptId, string CurrentVersion, string TargetVersion, string SetupPath, string? RollbackPath, DateTimeOffset StartedAt, string State);

    [GeneratedRegex(@"^\d+\.\d+\.\d+$", RegexOptions.CultureInvariant)] private static partial Regex VersionPattern();
    private static readonly Guid WINTRUST_ACTION_GENERIC_VERIFY_V2 = new("00AAC56B-CD44-11d0-8CC2-00C04FC295EE");
    [DllImport("wintrust.dll", ExactSpelling = true, PreserveSig = true, SetLastError = true)] private static extern uint WinVerifyTrust(IntPtr hwnd, [MarshalAs(UnmanagedType.LPStruct)] Guid actionId, ref WinTrustData data);
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] private struct WinTrustData
    {
        public uint StructSize; public IntPtr PolicyCallbackData; public IntPtr SipClientData; public uint UiChoice; public uint RevocationChecks; public uint UnionChoice; public IntPtr FileInfo; public uint StateAction; public IntPtr StateData; public IntPtr UrlReference; public uint ProviderFlags; public uint UiContext;
        public WinTrustData(IntPtr fileInfo) { StructSize = (uint)Marshal.SizeOf<WinTrustData>(); PolicyCallbackData = IntPtr.Zero; SipClientData = IntPtr.Zero; UiChoice = 2; RevocationChecks = 0; UnionChoice = 1; FileInfo = fileInfo; StateAction = 0; StateData = IntPtr.Zero; UrlReference = IntPtr.Zero; ProviderFlags = 0x00000100; UiContext = 0; }
    }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] private sealed class WinTrustFileInfo
    { public uint StructSize = (uint)Marshal.SizeOf<WinTrustFileInfo>(); [MarshalAs(UnmanagedType.LPWStr)] public string FilePath; public IntPtr FileHandle = IntPtr.Zero; public IntPtr KnownSubject = IntPtr.Zero; public WinTrustFileInfo(string path) { FilePath = path; } }
}
