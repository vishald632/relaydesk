using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text.Json;
using RelayDesk.Agent.Core;
namespace RelayDesk.Agent.Desktop;

internal static class NativeFileTransfer
{
    private const long MaximumBytes = 50L * 1024 * 1024;
    public static async Task<object> RunAsync(AgentConfig config, AgentCommand command, CancellationToken token)
    {
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(token); deadline.CancelAfter(TimeSpan.FromMinutes(5)); token = deadline.Token;
        var p = command.Payload; var id = p.GetProperty("transferId").GetString()!;
        if (!System.Text.RegularExpressions.Regex.IsMatch(id, "^transfer_[a-zA-Z0-9_-]{1,100}$")) throw new InvalidDataException("Invalid transfer ID.");
        using var http = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false }) { BaseAddress = new Uri(config.ServerUrl), Timeout = TimeSpan.FromMinutes(5) };
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", config.Secret);
        if (command.Type == "file-download") {
            var name = p.GetProperty("filename").GetString() ?? "file";
            if (name != Path.GetFileName(name) || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || name is "." or ".." || name.EndsWith('.') || name.EndsWith(' ')) throw new InvalidDataException("Unsafe transfer filename.");
            var size = p.GetProperty("sizeBytes").GetInt64();
            if (size < 1 || size > MaximumBytes) throw new InvalidDataException("File transfer exceeds 50 MiB.");
            var directory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads", "RelayDesk", id);
            Directory.CreateDirectory(directory); var target = Path.Combine(directory, name); var part = target + ".part";
            try {
                using var response = await http.GetAsync("/api/agent/files/download?agentId=" + Uri.EscapeDataString(config.AgentId) + "&transferId=" + Uri.EscapeDataString(id), HttpCompletionOption.ResponseHeadersRead, token);
                response.EnsureSuccessStatusCode();
                using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
                long count = 0;
                await using (var input = await response.Content.ReadAsStreamAsync(token))
                await using (var output = new FileStream(part, FileMode.CreateNew, FileAccess.Write, FileShare.None, 65536, true)) {
                    var buffer = new byte[65536]; int read;
                    while ((read = await input.ReadAsync(buffer, token)) != 0) {
                        count += read; if (count > size) throw new InvalidDataException("Transfer length differs from the authorized file.");
                        hash.AppendData(buffer, 0, read); await output.WriteAsync(buffer.AsMemory(0, read), token);
                    }
                }
                if (count != size || !string.Equals(Convert.ToHexString(hash.GetHashAndReset()), p.GetProperty("sha256").GetString(), StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("Transfer checksum did not match.");
                File.Move(part, target, false);
                return new { savedPath = target, sizeBytes = count };
            } finally { if (File.Exists(part)) File.Delete(part); }
        }
        var path = p.GetProperty("remotePath").GetString()!;
        // Local files only: avoid SMB credential disclosure and device/alternate data stream paths.
        if (path.Length < 4 || !char.IsLetter(path[0]) || path[1] != ':' || path[2] != '\\' || path[3..].Contains(':')) throw new InvalidDataException("Choose an absolute local drive file path.");
        await using var file = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read, 65536, true);
        if (file.Length < 1 || file.Length > MaximumBytes) throw new InvalidDataException("File must be between 1 byte and 50 MiB.");
        using var content = new StreamContent(file); content.Headers.ContentLength = file.Length;
        content.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/agent/files/upload?agentId=" + Uri.EscapeDataString(config.AgentId)) { Content = content };
        request.Headers.Add("x-relaydesk-transfer-id", id);
        using var uploaded = await http.SendAsync(request, token); uploaded.EnsureSuccessStatusCode();
        return new { sizeBytes = file.Length, message = "File uploaded to the authenticated transfer store." };
    }
}
