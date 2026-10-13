using System.IO.Compression;
using System.Text.Json;
using RelayDesk.Agent.Core;

namespace RelayDesk.Agent.Desktop;

internal static class DiagnosticsManager
{
    private static string StatusPath => Path.Combine(SecureConfigStore.DefaultDirectory, "native-agent-status.json");

    public static void WriteStatus(string status, bool online, string version)
    {
        try
        {
            Directory.CreateDirectory(SecureConfigStore.DefaultDirectory);
            var temporaryPath = StatusPath + ".new";
            File.WriteAllText(temporaryPath, JsonSerializer.Serialize(new
            {
                status,
                online,
                version,
                processId = Environment.ProcessId,
                updatedAt = DateTimeOffset.UtcNow,
            }, new JsonSerializerOptions(JsonSerializerDefaults.Web) { WriteIndented = true }));
            File.Move(temporaryPath, StatusPath, true);
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    public static string CreatePackage(string version)
    {
        var desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        var outputPath = Path.Combine(desktop, $"RelayDesk-Diagnostics-{DateTime.Now:yyyyMMdd-HHmmss}.zip");
        using var archive = ZipFile.Open(outputPath, ZipArchiveMode.Create);
        AddFileIfPresent(archive, StatusPath, "native-agent-status.json", 256 * 1024);
        AddFileIfPresent(archive, Path.Combine(SecureConfigStore.DefaultDirectory, "native-agent.log"), "native-agent.log", 1024 * 1024);
        AddFileIfPresent(archive, Path.Combine(SecureConfigStore.DefaultDirectory, "watchdog.log"), "watchdog.log", 512 * 1024);
        var summary = archive.CreateEntry("summary.json", CompressionLevel.Optimal);
        using var writer = new StreamWriter(summary.Open());
        writer.Write(JsonSerializer.Serialize(new
        {
            product = "RelayDesk Remote Support",
            version,
            operatingSystem = Environment.OSVersion.VersionString,
            architecture = System.Runtime.InteropServices.RuntimeInformation.OSArchitecture.ToString(),
            generatedAt = DateTimeOffset.UtcNow,
            enrollmentPresent = File.Exists(SecureConfigStore.DefaultPath),
            note = "Enrollment secrets and screen content are intentionally excluded.",
        }, new JsonSerializerOptions(JsonSerializerDefaults.Web) { WriteIndented = true }));
        return outputPath;
    }

    private static void AddFileIfPresent(ZipArchive archive, string sourcePath, string entryName, int maximumBytes)
    {
        if (!File.Exists(sourcePath)) return;
        using var source = new FileStream(sourcePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        if (source.Length > maximumBytes) source.Seek(-maximumBytes, SeekOrigin.End);
        var entry = archive.CreateEntry(entryName, CompressionLevel.Optimal);
        using var destination = entry.Open();
        source.CopyTo(destination);
    }
}
