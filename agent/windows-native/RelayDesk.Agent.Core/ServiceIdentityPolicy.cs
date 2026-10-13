namespace RelayDesk.Agent.Core;

// Pure policy separated from Windows calls so negative identity cases are testable.
public static class ServiceIdentityPolicy
{
    public static bool Matches(uint pipePid, uint servicePid, uint serviceState, uint serviceType, string binaryPath, string expectedPath, string account)
    {
        if (pipePid == 0 || pipePid != servicePid || serviceState != 4 || serviceType != 0x10) return false;
        if (!string.Equals(account, "LocalSystem", StringComparison.OrdinalIgnoreCase) && !string.Equals(account, @"NT AUTHORITY\SYSTEM", StringComparison.OrdinalIgnoreCase)) return false;
        // Accept only the exact installed executable, optionally quoted, without alternate arguments.
        var path = binaryPath.Trim();
        if (path.Length >= 2 && path[0] == '"' && path[^1] == '"') path = path[1..^1];
        return string.Equals(path, expectedPath, StringComparison.OrdinalIgnoreCase);
    }
}
