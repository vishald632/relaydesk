namespace RelayDesk.Agent.Core;

public sealed record StreamSample(int EncodedBytes, TimeSpan UploadDuration, bool Failed = false);
public sealed record QualityRecommendation(int FramesPerSecond, int MaxWidth, int JpegQuality, string NetworkClass);

public sealed class AdaptiveQualityController
{
    private double _smoothedUploadMs;
    private double _smoothedBitrateKbps;
    private int _stableSamples;

    public QualityRecommendation Observe(StreamSample sample, StreamSettings current)
    {
        var elapsedMs = Math.Max(1, sample.UploadDuration.TotalMilliseconds);
        var bitrateKbps = sample.EncodedBytes * 8d / elapsedMs;
        _smoothedUploadMs = _smoothedUploadMs == 0 ? elapsedMs : (_smoothedUploadMs * .8) + (elapsedMs * .2);
        _smoothedBitrateKbps = _smoothedBitrateKbps == 0 ? bitrateKbps : (_smoothedBitrateKbps * .8) + (bitrateKbps * .2);

        var overloaded = sample.Failed || _smoothedUploadMs > Math.Max(180, 900d / Math.Max(1, current.FramesPerSecond));
        if (overloaded)
        {
            _stableSamples = 0;
            return new QualityRecommendation(
                Math.Max(1, current.FramesPerSecond - 1),
                current.MaxWidth > 1280 ? Math.Max(1280, current.MaxWidth - 320) : current.MaxWidth,
                Math.Max(45, current.Quality - 6),
                "constrained");
        }

        _stableSamples++;
        if (_stableSamples >= 20 && _smoothedUploadMs < 100)
        {
            _stableSamples = 0;
            return new QualityRecommendation(
                Math.Min(8, current.FramesPerSecond + 1),
                Math.Min(1920, current.MaxWidth + 160),
                Math.Min(82, current.Quality + 2),
                "strong");
        }

        return new QualityRecommendation(current.FramesPerSecond, current.MaxWidth, current.Quality, "balanced");
    }
}
