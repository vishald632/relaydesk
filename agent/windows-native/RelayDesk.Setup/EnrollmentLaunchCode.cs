using System.Text.RegularExpressions;

namespace RelayDesk.Setup;

// A personalized download is an enrollment locator, not approval to install.
internal static class EnrollmentLaunchCode
{
    private static readonly Regex SetupName = new(
        @"\ARelayDesk-Setup-([A-Z0-9]{8})(?: \([0-9]+\))?\.exe\z",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    private static readonly Regex Code = new(@"\A[A-Z0-9]{8}\z", RegexOptions.CultureInvariant);

    public static string? FromSetupPath(string? path)
    {
        var match = SetupName.Match(Path.GetFileName(path ?? string.Empty));
        return match.Success ? FromManualEntry(match.Groups[1].Value) : null;
    }

    public static string? FromManualEntry(string? input)
    {
        if (string.IsNullOrWhiteSpace(input)) return null;
        var value = input.Trim().ToUpperInvariant();
        return Code.IsMatch(value) ? value : null;
    }
}
