namespace RelayDesk.Viewer;

internal sealed record LaunchRequest(Uri Server, string Ticket)
{
    public static LaunchRequest Parse(string value, Uri trustedServer)
    {
        if (!Uri.TryCreate(value, UriKind.Absolute, out var link) || link.Scheme != "relaydesk-native" || link.Host != "connect" || link.AbsolutePath.Trim('/') != "" || link.Fragment != "")
            throw new ArgumentException("Invalid RelayDesk viewer link. Reopen this device from your dashboard.");
        var query = new Dictionary<string,string>(StringComparer.Ordinal);
        foreach(var part in link.Query.TrimStart('?').Split('&',StringSplitOptions.RemoveEmptyEntries))
        {
            var pair = part.Split('=',2);
            if(pair.Length!=2 || !query.TryAdd(Uri.UnescapeDataString(pair[0]),Uri.UnescapeDataString(pair[1]))) throw new ArgumentException("Invalid launch parameters.");
        }
        if(query.Count!=2 || !query.TryGetValue("server",out var valueServer) || !Uri.TryCreate(valueServer,UriKind.Absolute,out var server) ||
           server.Scheme!="https" || server.UserInfo!="" || server.Query!="" || server.Fragment!="" || server.AbsolutePath!="/" ||
           trustedServer.Scheme!="https" || server.GetLeftPart(UriPartial.Authority)!=trustedServer.GetLeftPart(UriPartial.Authority))
            throw new ArgumentException("This viewer is configured for a different RelayDesk server.");
        if(!query.TryGetValue("ticket",out var ticket) || ticket.Length<40 || ticket.Length>200 || ticket.Any(c=>!char.IsAsciiLetterOrDigit(c) && c!='_' && c!='-'))
            throw new ArgumentException("The launch ticket is missing or invalid.");
        return new LaunchRequest(server,ticket);
    }
}
