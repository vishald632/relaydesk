namespace RelayDesk.Host.Viewer;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        try
        {
            if (args.Length != 1) throw new ArgumentException("RelayDesk Host Viewer must be opened from the RelayDesk dashboard.");
            var launch = LaunchRequest.Parse(args[0]);
            Application.Run(new ViewerForm(launch));
        }
        catch (Exception error)
        {
            MessageBox.Show(error.Message, "RelayDesk Host Viewer", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}

internal sealed record LaunchRequest(Uri Server, string Ticket)
{
    public static LaunchRequest Parse(string value)
    {
        if (!Uri.TryCreate(value, UriKind.Absolute, out var uri) || uri.Scheme != "relaydesk" || uri.Host != "connect")
            throw new ArgumentException("The RelayDesk launch link is invalid.");
        var query = uri.Query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries)
            .Select(item => item.Split('=', 2))
            .ToDictionary(item => Uri.UnescapeDataString(item[0]), item => item.Length > 1 ? Uri.UnescapeDataString(item[1]) : "", StringComparer.OrdinalIgnoreCase);
        if (!query.TryGetValue("server", out var serverText) || !Uri.TryCreate(serverText, UriKind.Absolute, out var server) || server.Scheme != Uri.UriSchemeHttps)
            throw new ArgumentException("The RelayDesk server address is invalid.");
        if (!query.TryGetValue("ticket", out var ticket) || ticket.Length < 40)
            throw new ArgumentException("The one-time RelayDesk launch ticket is missing.");
        return new LaunchRequest(server, ticket);
    }
}
