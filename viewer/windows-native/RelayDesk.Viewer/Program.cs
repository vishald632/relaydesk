using System.IO;
using System.Text.Json;
using System.Windows;

namespace RelayDesk.Viewer;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        try
        {
            // Never log process arguments: the protocol URL contains a single-use credential.
            using var settings = JsonDocument.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "viewer-settings.json")));
            var server = new Uri(settings.RootElement.GetProperty("server").GetString()!);
            if (args.Length != 1) { MessageBox.Show("Open a device in RelayDesk, then choose Windows app (preview).", "RelayDesk Viewer"); return; }
            var launch = LaunchRequest.Parse(args[0], server);
            var application = new Application { ShutdownMode = ShutdownMode.OnMainWindowClose };
            application.Run(new ViewerWindow(launch));
        }
        catch (Exception error) { MessageBox.Show(error.Message, "RelayDesk Viewer", MessageBoxButton.OK, MessageBoxImage.Error); }
    }
}
