using RelayDesk.Agent.Core;

internal static class CaptureCacheChecks
{
    private sealed class Resource : IDisposable
    {
        public int Disposals;
        public void Dispose() => Disposals++;
    }
    public static void Run()
    {
        var a = new Resource(); var b = new Resource(); var c = new Resource();
        using (var cache = new CaptureResourceCache<string, Resource>(2))
        {
            if (cache.GetOrCreate("A", () => a) != a) throw new Exception("First output not retained");
            cache.GetOrCreate("B", () => b);
            if (cache.GetOrCreate("A", () => throw new Exception("Repeated switch rebuilt GPU output")) != a)
                throw new Exception("Repeated monitor switch lost resource");
            try { cache.GetOrCreate("C", () => throw new InvalidOperationException("Unsupported output")); }
            catch (InvalidOperationException) { }
            if (cache.Count != 2 || a.Disposals != 0 || b.Disposals != 0) throw new Exception("Failed capture removed working outputs");
            cache.GetOrCreate("C", () => c);
            if (cache.Count != 2 || b.Disposals != 1 || a.Disposals != 0) throw new Exception("Cache did not evict only inactive LRU output");
            cache.Remove("A"); // DXGI access lost / monitor unplug.
            if (a.Disposals != 1 || cache.Count != 1) throw new Exception("Invalid output retained");
        }
        if (a.Disposals != 1 || b.Disposals != 1 || c.Disposals != 1) throw new Exception("Stop/pause did not dispose every GPU resource exactly once");
        Console.WriteLine("Capture cache: repeated switch reuse, bounded GPU retention, failed initialization rollback, invalidation and full disposal passed.");
    }
}
