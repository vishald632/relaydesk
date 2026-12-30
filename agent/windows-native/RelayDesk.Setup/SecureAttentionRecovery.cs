using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Principal;
using Microsoft.Win32;

namespace RelayDesk.Setup;

// Local interactive Windows administrator UI only. No server command, MSI
// custom action, service-update or unattended path can change this policy.
internal static class SecureAttentionRecovery
{
    private const string PolicyPath = @"SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System";
    private const string PolicyName = "SoftwareSASGeneration";
    private const string Caption = "RelayDesk · Ctrl+Alt+Delete recovery";
    private const string AdministratorHelp =
        "Ask your Windows administrator to review Computer Configuration → Administrative Templates → Windows Components → Windows Logon Options → Disable or enable software Secure Attention Sequence. " +
        "If approved, enable Services. Existing organization policies take precedence. After the agent's next device report, choose Check again in RelayDesk's Windows Security tools.";

    private static AttentionPolicyState ReadPolicy()
    {
        using var hive = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
        using var key = hive.OpenSubKey(PolicyPath);
        return ReadPolicy(key);
    }

    private static AttentionPolicyState ReadPolicy(RegistryKey? key)
    {
        if (key is null) return AttentionPolicyState.Restricted;
        var value = key.GetValue(PolicyName, null, RegistryValueOptions.DoNotExpandEnvironmentNames);
        if (value is null && key.GetValueNames().Contains(PolicyName, StringComparer.OrdinalIgnoreCase))
            return AttentionPolicyState.Restricted;
        return SecureAttentionPolicy.State(value);
    }

    internal static string StatusSummary()
    {
        try
        {
            return ReadPolicy() switch
            {
                AttentionPolicyState.ServicesAllowed => "Ctrl+Alt+Delete: Windows allows service requests. Verify availability in Session tools.",
                AttentionPolicyState.Missing => "Ctrl+Alt+Delete: service permission is not configured. Ask the PC administrator to review Windows Security in the RelayDesk tray.",
                _ => "Ctrl+Alt+Delete: policy is restricted or unavailable. Contact the PC administrator."
            };
        }
        catch (Exception error) when (error is UnauthorizedAccessException or System.Security.SecurityException or IOException)
        {
            return "Ctrl+Alt+Delete: Windows policy could not be read. Contact the PC administrator.";
        }
    }

    private static bool IsAdministrator()
    {
        using var identity = WindowsIdentity.GetCurrent();
        return new WindowsPrincipal(identity).IsInRole(WindowsBuiltInRole.Administrator);
    }

    // Fail closed if any Windows management check is unavailable. These checks
    // detect Windows domain, Entra/work-account and MDM registration; a local
    // administrator must still confirm any other organizational requirements.
    private static bool IsStandalone()
    {
        IntPtr name = IntPtr.Zero;
        IntPtr join = IntPtr.Zero;
        try
        {
            if (NetGetJoinInformation(null, out name, out var kind) != 0 || kind != 2) return false; // NetSetupWorkgroupName
            if (NetGetAadJoinInformation(null, out join) != 0 || join != IntPtr.Zero) return false;
            return IsDeviceRegisteredWithManagement(out var enrolled, 0, IntPtr.Zero) == 0 && !enrolled;
        }
        catch (Exception error) when (error is DllNotFoundException or EntryPointNotFoundException or BadImageFormatException) { return false; }
        finally
        {
            if (join != IntPtr.Zero) NetFreeAadJoinInformation(join);
            if (name != IntPtr.Zero) _ = NetApiBufferFree(name);
        }
    }

    private static void Help(IWin32Window? owner, string reason)
    {
        var guidance = reason + "\r\n\r\n" + AdministratorHelp;
        var editor = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "gpedit.msc");
        if (File.Exists(editor) &&
            MessageBox.Show(owner, guidance + "\r\n\r\nOpen Windows Group Policy Editor now?", Caption,
                MessageBoxButtons.YesNo, MessageBoxIcon.Information, MessageBoxDefaultButton.Button2) == DialogResult.Yes)
        {
            try { using var process = Process.Start(new ProcessStartInfo(editor) { UseShellExecute = true }); }
            catch (Exception error) { MessageBox.Show(owner, "Windows policy editor could not open. " + error.Message, Caption, MessageBoxButtons.OK, MessageBoxIcon.Warning); }
        }
        else if (!File.Exists(editor)) MessageBox.Show(owner, guidance, Caption, MessageBoxButtons.OK, MessageBoxIcon.Information);
    }

    public static void Review(IWin32Window? owner = null, bool allowSetupChange = false)
    {
        try
        {
            using var current = Process.GetCurrentProcess();
            if (!Environment.UserInteractive) return;
            if (current.SessionId != (int)WTSGetActiveConsoleSessionId())
            {
                MessageBox.Show(owner, "Recovery review requires the active Windows console. No policy was changed.",
                    Caption, MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            var policy = ReadPolicy();
            var admin = allowSetupChange && IsAdministrator();
            var unmanaged = admin && policy == AttentionPolicyState.Missing && IsStandalone();
            var action = SecureAttentionPolicy.Action(policy, admin, unmanaged);
            if (action == AttentionSetupAction.AlreadyAllowed)
            {
                MessageBox.Show(owner, "Windows already permits services to request Ctrl+Alt+Delete. RelayDesk needs a ready service and an authorized control session. Check the Windows Security tools after the next device report.", Caption, MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            if (action == AttentionSetupAction.ReferToAdministrator)
            {
                Help(owner, policy == AttentionPolicyState.Restricted
                    ? "An existing restriction or unavailable policy prevents setup from enabling this feature."
                    : !allowSetupChange ? "No service permission is configured. This status check is read-only."
                    : !admin ? "Setup does not have administrator rights. Windows policy was left unchanged."
                    : "This device is managed or its management status could not be verified. Windows policy was left unchanged.");
                return;
            }
            var accepted = MessageBox.Show(owner,
                "Enable Ctrl+Alt+Delete recovery on this computer?\r\n\r\nThis sets the unconfigured Windows software Secure Attention policy to Services. It permits Windows services generally to request the Windows Security screen. The setting remains after uninstall. Only approve if you administer this PC and your organization permits it. Existing configured or managed policies will not be overwritten.\r\n\r\nRelayDesk still requires an authorized remote-control session. Choose No to keep Windows policy unchanged.",
                Caption, MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2);
            if (accepted != DialogResult.Yes) return;
            // Repeat the management and elevation checks after the confirmation.
            var elevated = IsAdministrator();
            var standalone = IsStandalone();
            using var hive = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
            using var key = hive.OpenSubKey(PolicyPath, writable: true);
            if (key is null || !SecureAttentionPolicy.CanApply(accepted == DialogResult.Yes, ReadPolicy(key), elevated, standalone))
            {
                Help(owner, "The eligibility check changed after approval. RelayDesk did not write a policy setting.");
                return;
            }
            key.SetValue(PolicyName, 1, RegistryValueKind.DWord);
            var allowed = ReadPolicy() == AttentionPolicyState.ServicesAllowed;
            MessageBox.Show(owner, allowed
                ? "Windows policy now permits services. The RelayDesk agent will report this on its next heartbeat. Actual Ctrl+Alt+Delete delivery still depends on the service and active desktop."
                : "Windows did not retain the requested policy. Ask your Windows administrator to review it.",
                Caption, MessageBoxButtons.OK, allowed ? MessageBoxIcon.Information : MessageBoxIcon.Warning);
        }
        catch (Exception error) { MessageBox.Show(owner, "RelayDesk could not complete the Windows recovery review. " + error.Message + "\r\n\r\n" + AdministratorHelp, Caption, MessageBoxButtons.OK, MessageBoxIcon.Warning); }
    }

    [DllImport("netapi32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int NetGetJoinInformation(string? server, out IntPtr name, out int joinStatus);
    [DllImport("netapi32.dll")]
    private static extern int NetApiBufferFree(IntPtr buffer);
    [DllImport("netapi32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int NetGetAadJoinInformation(string? tenantId, out IntPtr joinInfo);
    [DllImport("netapi32.dll")]
    private static extern void NetFreeAadJoinInformation(IntPtr joinInfo);
    [DllImport("mdmregistration.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int IsDeviceRegisteredWithManagement([MarshalAs(UnmanagedType.Bool)] out bool registered, uint upnLength, IntPtr upn);
    [DllImport("kernel32.dll")]
    private static extern uint WTSGetActiveConsoleSessionId();
}
