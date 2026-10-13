using System.Security.Cryptography;
using System.Security.AccessControl;
using System.Security.Principal;

namespace RelayDesk.Agent.Service;

internal static class ServiceIpcSecretStore
{
    public static string DirectoryPath => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "RelayDesk");
    public static string SecretPath => Path.Combine(DirectoryPath, "service-ipc.secret");

    public static byte[] LoadOrCreate()
    {
        Directory.CreateDirectory(DirectoryPath);
        if (File.Exists(SecretPath))
        {
            ApplyDesktopReadAccess();
            return ProtectedData.Unprotect(File.ReadAllBytes(SecretPath), null, DataProtectionScope.LocalMachine);
        }

        var secret = RandomNumberGenerator.GetBytes(32);
        var protectedSecret = ProtectedData.Protect(secret, null, DataProtectionScope.LocalMachine);
        var temporary = SecretPath + ".new";
        File.WriteAllBytes(temporary, protectedSecret);
        File.Move(temporary, SecretPath, true);
        ApplyDesktopReadAccess();
        return secret;
    }

    private static void ApplyDesktopReadAccess()
    {
        var security = new FileSecurity();
        security.SetAccessRuleProtection(true, false);
        foreach (var sid in new[] { WellKnownSidType.LocalSystemSid, WellKnownSidType.BuiltinAdministratorsSid })
            security.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(sid, null), FileSystemRights.FullControl, AccessControlType.Allow));
        security.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(WellKnownSidType.InteractiveSid, null), FileSystemRights.Read, AccessControlType.Allow));
        new FileInfo(SecretPath).SetAccessControl(security);
    }
}
