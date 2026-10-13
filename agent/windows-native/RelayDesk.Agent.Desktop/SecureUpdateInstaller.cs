using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using RelayDesk.Agent.Core;

namespace RelayDesk.Agent.Desktop;

internal static class SecureUpdateInstaller
{
    private static readonly Guid VerifyAction = new("00AAC56B-CD44-11d0-8CC2-00C04FC295EE");

    public static async Task<string> DownloadAndVerifyAsync(UpdateManifest manifest, CancellationToken cancellationToken)
    {
        if (!manifest.Available || string.IsNullOrWhiteSpace(manifest.Version)) throw new InvalidDataException("The update manifest is incomplete.");
        if (!Uri.TryCreate(manifest.DownloadUrl, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps)
            throw new InvalidDataException("RelayDesk rejected a non-HTTPS update address.");
        var expectedHash = NormalizeHex(manifest.Sha256);
        var expectedThumbprint = NormalizeHex(manifest.PublisherThumbprint);
        if (expectedHash.Length != 64 || expectedThumbprint.Length < 40)
            throw new InvalidDataException("The update manifest is missing its SHA-256 hash or publisher identity.");

        var config = await SecureConfigStore.LoadAsync(cancellationToken: cancellationToken);
        if (uri.GetLeftPart(UriPartial.Authority) != new Uri(config.ServerUrl).GetLeftPart(UriPartial.Authority)) throw new UnauthorizedAccessException("Updates must come from the enrolled server.");
        if (!Version.TryParse(manifest.Version, out var offeredVersion) || offeredVersion <= Version.Parse(AgentRuntime.Version)) throw new InvalidDataException("Manual updates must be newer than the installed agent.");
#pragma warning disable SYSLIB0057
        using var installedSigner = new X509Certificate2(X509Certificate.CreateFromSignedFile(Environment.ProcessPath!));
#pragma warning restore SYSLIB0057
        if (!string.Equals(NormalizeHex(installedSigner.Thumbprint), expectedThumbprint, StringComparison.Ordinal)) throw new CryptographicException("The update publisher differs from the installed agent. Use an administrator-approved installer to change publisher.");
        var directory = Path.Combine(Path.GetTempPath(), "RelayDesk", manifest.Version);
        Directory.CreateDirectory(directory);
        var path = Path.Combine(directory, "RelayDesk-Setup.exe");
        using (var client = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false }) { Timeout = TimeSpan.FromMinutes(5) })
        using (var response = await client.GetAsync(uri, HttpCompletionOption.ResponseHeadersRead, cancellationToken))
        {
            response.EnsureSuccessStatusCode();
            await using var source = await response.Content.ReadAsStreamAsync(cancellationToken);
            await using var destination = new FileStream(path + ".new", FileMode.Create, FileAccess.Write, FileShare.None);
            await source.CopyToAsync(destination, cancellationToken);
        }
        File.Move(path + ".new", path, true);

        await using (var source = File.OpenRead(path))
        {
            var actualHash = Convert.ToHexString(await SHA256.HashDataAsync(source, cancellationToken));
            if (!CryptographicOperations.FixedTimeEquals(Convert.FromHexString(actualHash), Convert.FromHexString(expectedHash)))
                throw new CryptographicException("The downloaded update failed SHA-256 verification.");
        }
        VerifyAuthenticode(path);
#pragma warning disable SYSLIB0057 // .NET 10 has no replacement that extracts an Authenticode signer from a PE file.
        using var signer = new X509Certificate2(X509Certificate.CreateFromSignedFile(path));
#pragma warning restore SYSLIB0057
        if (!string.Equals(NormalizeHex(signer.Thumbprint), expectedThumbprint, StringComparison.Ordinal))
            throw new CryptographicException("The update was not signed by the approved RelayDesk publisher.");
        return path;
    }

    private static void VerifyAuthenticode(string path)
    {
        var fileInfo = new WinTrustFileInfo(path);
        var fileInfoPointer = Marshal.AllocHGlobal(Marshal.SizeOf(fileInfo));
        try
        {
            Marshal.StructureToPtr(fileInfo, fileInfoPointer, false);
            var data = new WinTrustData(fileInfoPointer);
            if (WinVerifyTrust(IntPtr.Zero, VerifyAction, ref data) != 0)
                throw new CryptographicException("Windows could not verify the update's Authenticode signature.");
        }
        finally
        {
            Marshal.DestroyStructure(fileInfoPointer, typeof(WinTrustFileInfo));
            Marshal.FreeHGlobal(fileInfoPointer);
        }
    }

    private static string NormalizeHex(string? value) => new((value ?? string.Empty).Where(Uri.IsHexDigit).Select(char.ToUpperInvariant).ToArray());

    [DllImport("wintrust.dll", ExactSpelling = true, PreserveSig = true, SetLastError = true)]
    private static extern uint WinVerifyTrust(IntPtr windowHandle, [MarshalAs(UnmanagedType.LPStruct)] Guid action, ref WinTrustData data);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private sealed class WinTrustFileInfo
    {
        public uint StructSize = (uint)Marshal.SizeOf<WinTrustFileInfo>();
        [MarshalAs(UnmanagedType.LPWStr)] public string FilePath;
        public IntPtr FileHandle = IntPtr.Zero;
        public IntPtr KnownSubject = IntPtr.Zero;
        public WinTrustFileInfo(string path) => FilePath = path;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct WinTrustData
    {
        public uint StructSize;
        public IntPtr PolicyCallbackData;
        public IntPtr SipClientData;
        public uint UiChoice;
        public uint RevocationChecks;
        public uint UnionChoice;
        public IntPtr FileInfo;
        public uint StateAction;
        public IntPtr StateData;
        public IntPtr UrlReference;
        public uint ProviderFlags;
        public uint UiContext;

        public WinTrustData(IntPtr fileInfo)
        {
            StructSize = (uint)Marshal.SizeOf<WinTrustData>();
            PolicyCallbackData = IntPtr.Zero;
            SipClientData = IntPtr.Zero;
            UiChoice = 2;
            RevocationChecks = 0;
            UnionChoice = 1;
            FileInfo = fileInfo;
            StateAction = 0;
            StateData = IntPtr.Zero;
            UrlReference = IntPtr.Zero;
            ProviderFlags = 0x00000100;
            UiContext = 0;
        }
    }
}
