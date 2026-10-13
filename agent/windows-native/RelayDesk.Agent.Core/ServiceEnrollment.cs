using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Security.Principal;
using System.Text.Json;
namespace RelayDesk.Agent.Core;

// Only the elevated installer provisions this authority. Interactive users cannot modify it.
public sealed record ServiceEnrollment(AgentConfig Config, string PublisherThumbprint)
{
    public static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    public static string DirectoryPath => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "RelayDesk", "authority");
    public static string FilePath => Path.Combine(DirectoryPath, "enrollment.dpapi");
    public static ServiceEnrollment Load()
    {
        var bytes = ProtectedData.Unprotect(File.ReadAllBytes(FilePath), null, DataProtectionScope.LocalMachine);
        try { return JsonSerializer.Deserialize<ServiceEnrollment>(bytes, JsonOptions) ?? throw new InvalidDataException("Service enrollment is missing."); }
        finally { CryptographicOperations.ZeroMemory(bytes); }
    }
    public void Save()
    {
        Config.Validate();
        var acl = new DirectorySecurity(); acl.SetAccessRuleProtection(true, false);
        foreach (var sid in new[] { WellKnownSidType.LocalSystemSid, WellKnownSidType.BuiltinAdministratorsSid })
            acl.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(sid, null), FileSystemRights.FullControl, InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
        FileSystemAclExtensions.Create(new DirectoryInfo(DirectoryPath), acl);
        FileSystemAclExtensions.SetAccessControl(new DirectoryInfo(DirectoryPath), acl);
        var bytes = JsonSerializer.SerializeToUtf8Bytes(this, JsonOptions);
        try { File.WriteAllBytes(FilePath + ".new", ProtectedData.Protect(bytes, null, DataProtectionScope.LocalMachine)); File.Move(FilePath + ".new", FilePath, true); }
        finally { CryptographicOperations.ZeroMemory(bytes); }
    }
    public static void Provision(AgentConfig config)
    {
        using var identity = WindowsIdentity.GetCurrent();
        if (!new WindowsPrincipal(identity).IsInRole(WindowsBuiltInRole.Administrator)) throw new UnauthorizedAccessException("Service provisioning requires installation administrator approval.");
        var signer = "";
        try {
#pragma warning disable SYSLIB0057
            using var cert = new X509Certificate2(X509Certificate.CreateFromSignedFile(Path.Combine(AppContext.BaseDirectory, "RelayDesk.Agent.Service.exe")));
#pragma warning restore SYSLIB0057
            signer = cert.Thumbprint;
        } catch (CryptographicException) { /* Unsigned beta: automatic updates remain unavailable. */ }
        new ServiceEnrollment(config, signer).Save();
    }
}
