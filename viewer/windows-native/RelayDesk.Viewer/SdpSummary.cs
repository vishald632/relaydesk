using System.Text.RegularExpressions;

namespace RelayDesk.Viewer;

internal static class SdpSummary
{
    // Keep only numeric counts and enumerated protocol facts. Never retain SDP,
    // IPs, hostnames, stream IDs, fingerprints, ICE usernames or ICE passwords.
    public static object Create(string sdp)
    {
        var lines=sdp.Split('\n').Select(line=>line.TrimEnd('\r')).ToArray();
        var h264=lines.Select(line=>Regex.Match(line,@"^a=rtpmap:(\d{1,3}) H264/90000$",RegexOptions.IgnoreCase))
            .Where(match=>match.Success).Select(match=>int.Parse(match.Groups[1].Value)).Where(pt=>pt<=127).ToArray();
        var profiles=lines.Where(line=>line.StartsWith("a=fmtp:",StringComparison.Ordinal)).Select(line=>Regex.Match(line,@"(?:[ ;])profile-level-id=([0-9a-fA-F]{6})(?:[; ]|$)"))
            .Where(match=>match.Success).Select(match=>match.Groups[1].Value.ToLowerInvariant()).Distinct().ToArray();
        return new {
            characters=sdp.Length,mediaSections=lines.Count(line=>line.StartsWith("m=",StringComparison.Ordinal)),
            videoSections=lines.Count(line=>line.StartsWith("m=video ",StringComparison.Ordinal)),h264Payloads=h264,profiles,
            directions=lines.Where(line=>line is "a=sendonly" or "a=recvonly" or "a=sendrecv" or "a=inactive").Distinct().Select(line=>line[2..]).ToArray(),
            setup=lines.Where(line=>line is "a=setup:active" or "a=setup:passive" or "a=setup:actpass").Distinct().Select(line=>line[8..]).ToArray(),
            hasIceUsername=lines.Any(line=>line.StartsWith("a=ice-ufrag:",StringComparison.Ordinal)),
            hasIcePassword=lines.Any(line=>line.StartsWith("a=ice-pwd:",StringComparison.Ordinal)),
            hasFingerprint=lines.Any(line=>line.StartsWith("a=fingerprint:",StringComparison.Ordinal)),
            candidateCount=lines.Count(line=>line.StartsWith("a=candidate:",StringComparison.Ordinal)),
            relayCandidates=lines.Count(line=>line.StartsWith("a=candidate:",StringComparison.Ordinal)&&line.Contains(" typ relay",StringComparison.Ordinal)),
            sourceGroups=lines.Count(line=>line.StartsWith("a=ssrc-group:",StringComparison.Ordinal)),
            streamAttributes=lines.Count(line=>line.StartsWith("a=msid:",StringComparison.Ordinal))
        };
    }
}
