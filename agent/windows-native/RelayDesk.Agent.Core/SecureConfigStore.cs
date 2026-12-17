using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace RelayDesk.Agent.Core;

public static class SecureConfigStore
{
    private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("RelayDesk.Agent.v1.config");
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = true,
    };

    public static string DefaultDirectory => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "RelayDesk");

    public static string DefaultPath => Path.Combine(DefaultDirectory, "config.dpapi");

    public static async Task SaveAsync(AgentConfig config, CancellationToken cancellationToken = default)
    {
        config.Validate(); Directory.CreateDirectory(DefaultDirectory);
        var plain = JsonSerializer.SerializeToUtf8Bytes(config, JsonOptions);
        try { await File.WriteAllBytesAsync(DefaultPath + ".new", ProtectedData.Protect(plain, Entropy, DataProtectionScope.CurrentUser), cancellationToken); File.Move(DefaultPath + ".new", DefaultPath, true); }
        finally { CryptographicOperations.ZeroMemory(plain); }
    }

    public static async Task ImportAsync(string sourcePath, string? destinationPath = null, CancellationToken cancellationToken = default)
    {
        if (!OperatingSystem.IsWindows())
            throw new PlatformNotSupportedException("DPAPI configuration protection requires Windows.");

        destinationPath ??= DefaultPath;
        var source = await File.ReadAllBytesAsync(sourcePath, cancellationToken);
        var config = JsonSerializer.Deserialize<AgentConfig>(source, JsonOptions)
            ?? throw new InvalidDataException("The enrollment configuration is empty.");
        config.Validate();

        var normalized = JsonSerializer.SerializeToUtf8Bytes(config, JsonOptions);
        var protectedBytes = ProtectedData.Protect(normalized, Entropy, DataProtectionScope.CurrentUser);
        var directory = Path.GetDirectoryName(destinationPath)
            ?? throw new InvalidDataException("The protected configuration path is invalid.");
        Directory.CreateDirectory(directory);
        var temporaryPath = destinationPath + ".new";
        await File.WriteAllBytesAsync(temporaryPath, protectedBytes, cancellationToken);
        File.Move(temporaryPath, destinationPath, true);
        CryptographicOperations.ZeroMemory(source);
        CryptographicOperations.ZeroMemory(normalized);
    }

    public static async Task<AgentConfig> LoadAsync(string? path = null, CancellationToken cancellationToken = default)
    {
        if (!OperatingSystem.IsWindows())
            throw new PlatformNotSupportedException("DPAPI configuration protection requires Windows.");

        path ??= DefaultPath;
        // Enrollment can load an existing profile before the WinForms message loop starts.
        var protectedBytes = await File.ReadAllBytesAsync(path, cancellationToken).ConfigureAwait(false);
        var plain = ProtectedData.Unprotect(protectedBytes, Entropy, DataProtectionScope.CurrentUser);
        try
        {
            var config = JsonSerializer.Deserialize<AgentConfig>(plain, JsonOptions)
                ?? throw new InvalidDataException("The protected configuration is empty.");
            config.Validate();
            return config;
        }
        finally
        {
            CryptographicOperations.ZeroMemory(plain);
        }
    }
}
