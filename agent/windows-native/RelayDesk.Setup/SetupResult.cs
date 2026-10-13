using System.Text.Json;

namespace RelayDesk.Setup;

internal static class SetupResult
{
    // A zero shell exit alone does not prove enrollment or service health.
    public static bool Validate(int exitCode, string? json, string error, string logPath)
    {
        string? detail = null;
        if (!string.IsNullOrWhiteSpace(json))
        {
            try
            {
                using var document = JsonDocument.Parse(json.TrimStart('\uFEFF'));
                var root = document.RootElement;
                if (root.ValueKind == JsonValueKind.Object)
                {
                    var status = Text(root, "status");
                    if (exitCode == 0 && status == "completed" && Flag(root, "serviceRunning") && Flag(root, "enrollmentValid"))
                        return Flag(root, "restartRequired");
                    if (status == "failed") detail = $"{Text(root, "stage")}: {Text(root, "message")}";
                }
            }
            catch (JsonException) { }
        }
        if (string.IsNullOrWhiteSpace(detail))
            detail = string.IsNullOrWhiteSpace(error)
                ? $"Setup could not confirm completion (exit {exitCode})."
                : error.Trim();
        if (detail.Length > 1800) detail = detail[..1800];
        throw new InvalidOperationException($"{detail}\r\n\r\nDetails: {logPath}\r\nRetry in this window to keep the same enrollment.");
    }

    private static bool Flag(JsonElement root, string name) => root.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.True;
    private static string? Text(JsonElement root, string name) => root.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;
}
