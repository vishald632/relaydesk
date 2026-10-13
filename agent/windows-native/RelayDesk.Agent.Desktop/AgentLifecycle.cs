using RelayDesk.Agent.Core;

namespace RelayDesk.Agent.Desktop;

internal static class AgentLifecycle
{
    public static string UserExitPath => Path.Combine(SecureConfigStore.DefaultDirectory, "agent-exit-requested");
    public static string UpdateLockPath => Path.Combine(SecureConfigStore.DefaultDirectory, "agent-update.lock");

    public static void ClearUserExitMarker()
    {
        try { File.Delete(UserExitPath); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }
}
