using System.Runtime.InteropServices;
using System.Drawing.Imaging;
using Microsoft.MixedReality.WebRTC;
using RelayDesk.Agent.Core;
using SharpGen.Runtime;
using Vortice.Direct3D;
using Vortice.Direct3D11;
using Vortice.DXGI;
using static Vortice.Direct3D11.D3D11;
using static Vortice.DXGI.DXGI;

namespace RelayDesk.Agent.Desktop;

/// <summary>
/// Uses the desktop-only DXGI duplication API as the primary capture backend.
/// DXGI does not draw the Windows.Graphics.Capture privacy border. If an output
/// cannot be duplicated, RelayDesk keeps the proven Windows Graphics Capture
/// implementation as an automatic fallback instead of stopping the session.
/// </summary>
internal sealed partial class DxgiDesktopCaptureSource : IDesktopCaptureSource
{
    private readonly object _gate = new();
    private readonly Action<string> _log;
    private WindowsGraphicsCaptureSource? _windowsCapture;
    private CancellationTokenSource? _captureLifetime;
    private Task? _captureTask;
    private NativeArgbFrame? _latestFrame;
    private string _monitorId = "display-0";
    private int _targetFps = 60;
    private int _maxWidth = 1920;
    private bool _usingFallback;
    private bool _disposed;
    private string? _failureDetail;

    public DxgiDesktopCaptureSource(Action<string> log) => _log = log;

    public string BackendName => Volatile.Read(ref _usingFallback) ? _windowsCapture?.BackendName ?? "Windows Graphics Capture" : "DXGI Desktop Duplication";
    public int Width => Volatile.Read(ref _usingFallback) ? _windowsCapture?.Width ?? 0 : ReadFrameDimension(width: true);
    public int Height => Volatile.Read(ref _usingFallback) ? _windowsCapture?.Height ?? 0 : ReadFrameDimension(width: false);
    public long CapturedFrames => Volatile.Read(ref _usingFallback) ? _windowsCapture?.CapturedFrames ?? 0 : Interlocked.Read(ref _capturedFrames);
    public string? FailureDetail => Volatile.Read(ref _failureDetail) ?? _windowsCapture?.FailureDetail;
    private long _capturedFrames;
    private long _selectionVersion;

    public void Start(string monitorId, int targetFps, int maxWidth)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        // Only the capture loop owns GPU resources. A selection change keeps
        // that loop and its bounded cache alive; it never starts parallel capture.
        if (_captureTask is { IsCompleted: false } && !Volatile.Read(ref _usingFallback))
        {
            lock (_gate)
            {
                Volatile.Write(ref _monitorId, monitorId);
                _selectionVersion++;
                _latestFrame?.Dispose();
                _latestFrame = null;
                Interlocked.Exchange(ref _capturedFrames, 0);
            }
            UpdateProfile(targetFps, maxWidth);
            return;
        }
        Stop();
        Volatile.Write(ref _failureDetail, null);
        Volatile.Write(ref _usingFallback, false);
        lock (_gate)
        {
            _monitorId = monitorId;
            _selectionVersion++;
            Interlocked.Exchange(ref _capturedFrames, 0);
        }
        UpdateProfile(targetFps, maxWidth);

        try
        {
            var monitor = NativeDesktop.ResolveMonitorHandle(monitorId);
            var session = DxgiSession.Create(monitor);
            var lifetime = new CancellationTokenSource();
            var token = lifetime.Token;
            _captureLifetime = lifetime;
            _captureTask = Task.Run(() => CaptureLoopAsync(session, monitor, monitorId, token));
            _log("Capture backend selected: DXGI Desktop Duplication (borderless).");
        }
        catch (Exception error)
        {
            StartWindowsFallback($"DXGI initialization failed: {error.Message}");
        }
    }

    public void UpdateProfile(int targetFps, int maxWidth)
    {
        Volatile.Write(ref _targetFps, Math.Clamp(targetFps, 30, 60));
        Volatile.Write(ref _maxWidth, maxWidth <= 0 ? 3840 : Math.Clamp(maxWidth, 960, 3840));
        if (Volatile.Read(ref _usingFallback)) _windowsCapture?.UpdateProfile(targetFps, maxWidth);
    }

    public void CompleteFrameRequest(in FrameRequest request)
    {
        if (Volatile.Read(ref _usingFallback))
        {
            _windowsCapture?.CompleteFrameRequest(request);
            return;
        }
        lock (_gate)
        {
            if (_latestFrame is null) return;
            _latestFrame.Complete(request);
            Interlocked.Increment(ref _capturedFrames);
        }
    }

    private async Task CaptureLoopAsync(DxgiSession session, IntPtr monitor, string monitorId, CancellationToken cancellationToken)
    {
        var resetFailures = 0;
        var observedSelection = -1L;
        var firstFrameSince = Environment.TickCount64;
        using var sessions = new RelayDesk.Agent.Core.CaptureResourceCache<IntPtr, DxgiSession>(2);
        sessions.Add(monitor, session);
        try
        {
            while (!cancellationToken.IsCancellationRequested && !Volatile.Read(ref _usingFallback))
            {
                try
                {
                    var requestedMonitor = Volatile.Read(ref _monitorId);
                    if (!string.Equals(requestedMonitor, monitorId, StringComparison.Ordinal))
                    {
                        monitor = NativeDesktop.ResolveMonitorHandle(requestedMonitor);
                        session = sessions.GetOrCreate(monitor, () => DxgiSession.Create(monitor));
                        monitorId = requestedMonitor;
                        resetFailures = 0;
                        _log($"Native monitor capture selected {monitorId}; GPU cache entries={sessions.Count}.");
                    }
                    var selectionVersion = Interlocked.Read(ref _selectionVersion);
                    if (observedSelection != selectionVersion)
                    {
                        observedSelection = selectionVersion;
                        firstFrameSince = Environment.TickCount64;
                    }
                    var startedAt = Environment.TickCount64;
                    if (session.TryCapture(100, out var pixels, out var width, out var height))
                    {
                        var scaled = NativeArgbFrame.Scale(pixels, width, height, Volatile.Read(ref _maxWidth));
                        lock (_gate)
                        {
                            if (cancellationToken.IsCancellationRequested) { scaled.Dispose(); return; }
                            if (selectionVersion != _selectionVersion || !string.Equals(monitorId, _monitorId, StringComparison.Ordinal)) { scaled.Dispose(); continue; }
                            var previous = _latestFrame;
                            _latestFrame = scaled;
                            previous?.Dispose();
                        }
                        resetFailures = 0;
                    }
                    // AcquireNextFrame can time out without throwing, for
                    // example after a cached monitor selection or a display change.
                    // Keep a successfully cached static frame; fall back only
                    // if no frame has arrived for this selection.
                    if (selectionVersion == Interlocked.Read(ref _selectionVersion) &&
                        NativePublisherPolicy.ShouldFallbackForFirstFrame(Width, Height, Environment.TickCount64 - firstFrameSince))
                    {
                        StartWindowsFallback("DXGI did not produce an initial desktop frame within its bounded wait.", cancellationToken);
                        return;
                    }

                    var frameBudget = Math.Max(1, 1_000 / Volatile.Read(ref _targetFps));
                    var remaining = frameBudget - (int)Math.Min(int.MaxValue, Environment.TickCount64 - startedAt);
                    if (remaining > 0) await Task.Delay(remaining, cancellationToken);
                }
                catch (DxgiAccessLostException error)
                {
                    sessions.Remove(monitor);
                    resetFailures += 1;
                    if (resetFailures >= 3)
                    {
                        StartWindowsFallback($"DXGI repeatedly lost the display: {error.Message}", cancellationToken);
                        return;
                    }
                    _log($"DXGI display changed; rebuilding capture ({resetFailures}/3).");
                    await Task.Delay(350 * resetFailures, cancellationToken);
                    session = sessions.GetOrCreate(monitor, () => DxgiSession.Create(monitor));
                }
            }
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) { }
        catch (Exception error) when (!cancellationToken.IsCancellationRequested)
        {
            StartWindowsFallback($"DXGI capture stopped: {error.Message}", cancellationToken);
        }
        finally { /* The cache disposes every output on stop, pause or failure. */ }
    }

    private void StartWindowsFallback(string reason, CancellationToken cancellationToken = default)
    {
        if (_disposed || cancellationToken.IsCancellationRequested || Interlocked.Exchange(ref _usingFallback, true)) return;
        _log($"{reason} Switching to Windows Graphics Capture fallback.");
        try
        {
            _windowsCapture = new WindowsGraphicsCaptureSource();
            _windowsCapture.Start(_monitorId, Volatile.Read(ref _targetFps), Volatile.Read(ref _maxWidth));
            _log("Capture backend selected: Windows Graphics Capture fallback.");
        }
        catch (Exception error)
        {
            Volatile.Write(ref _usingFallback, false);
            Volatile.Write(ref _failureDetail, $"Both desktop capture engines failed: {error.Message}");
            throw;
        }
    }

    private int ReadFrameDimension(bool width)
    {
        lock (_gate) return _latestFrame is null ? 0 : width ? _latestFrame.Width : _latestFrame.Height;
    }

    private void Stop()
    {
        _captureLifetime?.Cancel();
        try { _captureTask?.Wait(TimeSpan.FromSeconds(2)); }
        catch (AggregateException error) { _log($"Capture task ended: {error.GetBaseException().Message}"); }
        _captureLifetime?.Dispose();
        _captureLifetime = null;
        _captureTask = null;
        _windowsCapture?.Dispose();
        _windowsCapture = null;
        lock (_gate)
        {
            _latestFrame?.Dispose();
            _latestFrame = null;
        }
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        Stop();
    }

    private sealed class DxgiSession : IDisposable
    {
        private readonly IDXGIFactory1 _factory;
        private readonly IDXGIAdapter1 _adapter;
        private readonly IDXGIOutput _output;
        private readonly IDXGIOutput1 _output1;
        private readonly ID3D11Device _device;
        private readonly ID3D11DeviceContext _context;
        private readonly IDXGIOutputDuplication _duplication;
        private readonly ID3D11Texture2D _staging;
        private readonly int _width;
        private readonly int _height;
        private readonly int _desktopLeft;
        private readonly int _desktopTop;

        private DxgiSession(
            IDXGIFactory1 factory,
            IDXGIAdapter1 adapter,
            IDXGIOutput output,
            IDXGIOutput1 output1,
            ID3D11Device device,
            ID3D11DeviceContext context,
            IDXGIOutputDuplication duplication,
            ID3D11Texture2D staging,
            int width,
            int height,
            int desktopLeft,
            int desktopTop)
        {
            _factory = factory;
            _adapter = adapter;
            _output = output;
            _output1 = output1;
            _device = device;
            _context = context;
            _duplication = duplication;
            _staging = staging;
            _width = width;
            _height = height;
            _desktopLeft = desktopLeft;
            _desktopTop = desktopTop;
        }

        public static DxgiSession Create(IntPtr monitor)
        {
            var factory = CreateDXGIFactory1<IDXGIFactory1>();
            IDXGIAdapter1? selectedAdapter = null;
            IDXGIOutput? selectedOutput = null;
            IDXGIOutput1? output1 = null;
            ID3D11Device? device = null;
            ID3D11DeviceContext? context = null;
            IDXGIOutputDuplication? duplication = null;
            ID3D11Texture2D? staging = null;
            try
            {
                for (uint adapterIndex = 0; adapterIndex < 16 && selectedOutput is null; adapterIndex++)
                {
                    var adapterResult = factory.EnumAdapters1(adapterIndex, out var adapter);
                    if (adapterResult.Failure) break;
                    for (uint outputIndex = 0; outputIndex < 16; outputIndex++)
                    {
                        var outputResult = adapter.EnumOutputs(outputIndex, out var output);
                        if (outputResult.Failure) break;
                        if (output.Description.Monitor == monitor)
                        {
                            selectedAdapter = adapter;
                            selectedOutput = output;
                            break;
                        }
                        output.Dispose();
                    }
                    if (selectedOutput is null) adapter.Dispose();
                }

                if (selectedAdapter is null || selectedOutput is null)
                    throw new InvalidOperationException("DXGI could not match the selected Windows monitor.");
                if (selectedOutput.Description.Rotation != ModeRotation.Identity)
                    throw new NotSupportedException("DXGI portrait rotation is delegated to Windows Graphics Capture.");

                output1 = selectedOutput.QueryInterface<IDXGIOutput1>();
                var levels = new[] { FeatureLevel.Level_11_1, FeatureLevel.Level_11_0, FeatureLevel.Level_10_1, FeatureLevel.Level_10_0 };
                D3D11CreateDevice(selectedAdapter, DriverType.Unknown, DeviceCreationFlags.BgraSupport, levels, out device, out context).CheckError();
                duplication = output1.DuplicateOutput(device);
                var bounds = selectedOutput.Description.DesktopCoordinates;
                var width = bounds.Right - bounds.Left;
                var height = bounds.Bottom - bounds.Top;
                if (width <= 0 || height <= 0) throw new InvalidOperationException("DXGI returned an invalid monitor size.");
                var description = new Texture2DDescription(
                    Format.B8G8R8A8_UNorm,
                    (uint)width,
                    (uint)height,
                    1,
                    1,
                    BindFlags.None,
                    ResourceUsage.Staging,
                    CpuAccessFlags.Read,
                    1,
                    0,
                    ResourceOptionFlags.None);
                staging = device.CreateTexture2D(description);
                return new DxgiSession(factory, selectedAdapter, selectedOutput, output1, device, context, duplication, staging, width, height, bounds.Left, bounds.Top);
            }
            catch
            {
                staging?.Dispose();
                duplication?.Dispose();
                context?.Dispose();
                device?.Dispose();
                output1?.Dispose();
                selectedOutput?.Dispose();
                selectedAdapter?.Dispose();
                factory.Dispose();
                throw;
            }
        }

        public bool TryCapture(uint timeoutMilliseconds, out byte[] pixels, out int width, out int height)
        {
            pixels = [];
            width = _width;
            height = _height;
            var result = _duplication.AcquireNextFrame(timeoutMilliseconds, out var frameInfo, out var resource);
            if (result == Vortice.DXGI.ResultCode.WaitTimeout) return false;
            if (result == Vortice.DXGI.ResultCode.AccessLost || result == Vortice.DXGI.ResultCode.SessionDisconnected)
                throw new DxgiAccessLostException(result.ToString());
            result.CheckError();

            try
            {
                using (resource)
                using (var texture = resource.QueryInterface<ID3D11Texture2D>())
                {
                    _context.CopyResource(_staging, texture);
                    _context.Map(_staging, 0, MapMode.Read, Vortice.Direct3D11.MapFlags.None, out var mapped).CheckError();
                    try
                    {
                        var rowBytes = checked(_width * 4);
                        pixels = new byte[checked(rowBytes * _height)];
                        for (var row = 0; row < _height; row++)
                            Marshal.Copy(mapped.DataPointer + row * (int)mapped.RowPitch, pixels, row * rowBytes, rowBytes);
                    }
                    finally { _context.Unmap(_staging, 0); }
                }
                if (frameInfo.PointerPosition.Visible)
                    CursorOverlay.Draw(pixels, _width, _height, _desktopLeft, _desktopTop);
            }
            finally { _duplication.ReleaseFrame(); }
            return true;
        }

        public void Dispose()
        {
            _staging.Dispose();
            _duplication.Dispose();
            _context.Dispose();
            _device.Dispose();
            _output1.Dispose();
            _output.Dispose();
            _adapter.Dispose();
            _factory.Dispose();
        }
    }

    private static partial class CursorOverlay
    {
        private const int CursorShowing = 0x00000001;

        public static void Draw(byte[] pixels, int width, int height, int desktopLeft, int desktopTop)
        {
            var cursor = new CursorInfo { Size = Marshal.SizeOf<CursorInfo>() };
            if (GetCursorInfo(ref cursor) == 0 || (cursor.Flags & CursorShowing) == 0 || cursor.Handle == IntPtr.Zero) return;

            var iconInfo = new IconInfo();
            if (GetIconInfo(cursor.Handle, out iconInfo) == 0) return;
            try
            {
                var x = cursor.Position.X - desktopLeft - (int)iconInfo.HotspotX;
                var y = cursor.Position.Y - desktopTop - (int)iconInfo.HotspotY;
                var pin = GCHandle.Alloc(pixels, GCHandleType.Pinned);
                try
                {
                    using var bitmap = new Bitmap(width, height, width * 4, PixelFormat.Format32bppArgb, pin.AddrOfPinnedObject());
                    using var graphics = Graphics.FromImage(bitmap);
                    using var icon = (Icon)Icon.FromHandle(cursor.Handle).Clone();
                    graphics.DrawIconUnstretched(icon, new Rectangle(x, y, icon.Width, icon.Height));
                }
                finally { pin.Free(); }
            }
            finally
            {
                if (iconInfo.MaskBitmap != IntPtr.Zero) _ = DeleteObject(iconInfo.MaskBitmap);
                if (iconInfo.ColorBitmap != IntPtr.Zero) _ = DeleteObject(iconInfo.ColorBitmap);
            }
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct NativePoint
        {
            public int X;
            public int Y;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct CursorInfo
        {
            public int Size;
            public int Flags;
            public IntPtr Handle;
            public NativePoint Position;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct IconInfo
        {
            public int IsIcon;
            public uint HotspotX;
            public uint HotspotY;
            public IntPtr MaskBitmap;
            public IntPtr ColorBitmap;
        }

        [LibraryImport("user32.dll")]
        private static partial int GetCursorInfo(ref CursorInfo cursorInfo);

        [LibraryImport("user32.dll")]
        private static partial int GetIconInfo(IntPtr icon, out IconInfo iconInfo);

        [LibraryImport("gdi32.dll")]
        private static partial int DeleteObject(IntPtr graphicsObject);
    }

    private sealed class NativeArgbFrame : IDisposable
    {
        private readonly byte[] _buffer;
        private GCHandle _pin;
        public int Width { get; }
        public int Height { get; }

        private NativeArgbFrame(byte[] buffer, int width, int height)
        {
            _buffer = buffer;
            Width = width;
            Height = height;
            _pin = GCHandle.Alloc(_buffer, GCHandleType.Pinned);
        }

        public static NativeArgbFrame Scale(byte[] source, int width, int height, int maxWidth)
        {
            var targetWidth = maxWidth > 0 && width > maxWidth ? maxWidth : width;
            targetWidth &= ~1;
            var targetHeight = Math.Max(2, (int)Math.Round(height * (double)targetWidth / width)) & ~1;
            if (targetWidth == width && targetHeight == height) return new NativeArgbFrame(source, width, height);

            var output = new byte[checked(targetWidth * targetHeight * 4)];
            for (var y = 0; y < targetHeight; y++)
            {
                var sourceY = y * height / targetHeight;
                for (var x = 0; x < targetWidth; x++)
                {
                    var sourceX = x * width / targetWidth;
                    var input = (sourceY * width + sourceX) * 4;
                    var destination = (y * targetWidth + x) * 4;
                    Buffer.BlockCopy(source, input, output, destination, 4);
                }
            }
            return new NativeArgbFrame(output, targetWidth, targetHeight);
        }

        public void Complete(in FrameRequest request)
        {
            request.CompleteRequest(new Argb32VideoFrame
            {
                data = _pin.AddrOfPinnedObject(),
                width = (uint)Width,
                height = (uint)Height,
                stride = Width * 4,
            });
        }

        public void Dispose()
        {
            if (_pin.IsAllocated) _pin.Free();
        }
    }

    private sealed class DxgiAccessLostException(string message) : Exception(message);
}
