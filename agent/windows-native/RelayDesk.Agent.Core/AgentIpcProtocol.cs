using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace RelayDesk.Agent.Core;

public sealed record AgentIpcMessage(string Type, string Nonce, long Timestamp, string Payload, string Signature);

public static class AgentIpcProtocol
{
    public const string PipeName = "RelayDesk.Agent.Service.v2";
    public static readonly TimeSpan MaximumClockSkew = TimeSpan.FromMinutes(2);

    public static AgentIpcMessage Create(string type, string payload, ReadOnlySpan<byte> secret)
    {
        var nonce = Convert.ToHexString(RandomNumberGenerator.GetBytes(16));
        var timestamp = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        return new AgentIpcMessage(type, nonce, timestamp, payload, Sign(type, nonce, timestamp, payload, secret));
    }

    public static bool Verify(AgentIpcMessage message, ReadOnlySpan<byte> secret, ISet<string>? usedNonces = null)
    {
        var sentAt = DateTimeOffset.FromUnixTimeSeconds(message.Timestamp);
        if ((DateTimeOffset.UtcNow - sentAt).Duration() > MaximumClockSkew) return false;
        if (usedNonces is not null && !usedNonces.Add(message.Nonce)) return false;
        var expected = Sign(message.Type, message.Nonce, message.Timestamp, message.Payload, secret);
        try
        {
            return CryptographicOperations.FixedTimeEquals(Convert.FromHexString(expected), Convert.FromHexString(message.Signature));
        }
        catch (FormatException)
        {
            return false;
        }
    }

    public static string Serialize(AgentIpcMessage message) => JsonSerializer.Serialize(message, JsonOptions);
    public static AgentIpcMessage? Deserialize(string value) => JsonSerializer.Deserialize<AgentIpcMessage>(value, JsonOptions);

    private static string Sign(string type, string nonce, long timestamp, string payload, ReadOnlySpan<byte> secret)
    {
        var canonical = Encoding.UTF8.GetBytes($"{type}\n{nonce}\n{timestamp}\n{payload}");
        return Convert.ToHexString(HMACSHA256.HashData(secret, canonical));
    }

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
}
