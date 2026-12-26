using System.Runtime.InteropServices;
using Microsoft.MixedReality.WebRTC;
using RelayDesk.Agent.Core;
using Windows.Graphics.Capture;
using Windows.Graphics.DirectX;
using Windows.Graphics.DirectX.Direct3D11;
using Windows.Graphics.Imaging;
using Windows.Storage.Streams;
using WinRT;

namespace RelayDesk.Agent.Desktop;

/// <summary>
/// Captures the selected monitor through Windows.Graphics.Capture. Frames originate
/// on the GPU and are copied to the ARGB buffer requested by libwebrtc. H.264 is
/// encoded by the Media Foundation hardware encoder selected by mrwebrtc.
/// </summary>
internal sealed partial class WindowsGraphicsCaptureSource : IDesktopCaptureSource
{
    private readonly object _frameGate = new();
    private readonly IDirect3DDevice _direct3DDevice;
    private Direct3D11CaptureFramePool? _framePool;
    private GraphicsCaptureSession? _captureSession;
    private GraphicsCaptureItem? _captureItem;
    private NativeArgbFrame? _latestFrame;
    private int _frameCopyActive;
    private long _lastFrameTicks;
    private int _targetFps = 60;
    private int _maxWidth = 1920;
    private bool _disposed;
    private int _captureEpoch;
    private int _copyFailures;
    private string? _failureDetail;

    public WindowsGraphicsCaptureSource()
    {
        if (!OperatingSystem.IsWindowsVersionAtLeast(10, 0, 19041))
            throw new PlatformNotSupportedException("Windows Graphics Capture requires Windows 10 version 2004 or later.");
        if (!GraphicsCaptureSession.IsSupported())
            throw new PlatformNotSupportedException("Windows Graphics Capture is unavailable on this computer.");
        _direct3DDevice = CreateDirect3DDevice();
    }

    public int Width { get { lock (_frameGate) return _latestFrame?.Width ?? 0; } }
    public int Height { get { lock (_frameGate) return _latestFrame?.Height ?? 0; } }
    public string BackendName => "Windows Graphics Capture";
    private long _submittedFrames;
    public long CapturedFrames => Interlocked.Read(ref _submittedFrames);
    public string? FailureDetail => Volatile.Read(ref _failureDetail);

    public void Start(string monitorId, int targetFps, int maxWidth)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        StopCaptureSession();
        Volatile.Write(ref _failureDetail, null);
        Interlocked.Exchange(ref _copyFailures, 0);
        Interlocked.Exchange(ref _submittedFrames, 0);
        UpdateProfile(targetFps, maxWidth);

        var monitor = NativeDesktop.ResolveMonitorHandle(monitorId);
        _captureItem = CreateCaptureItemForMonitor(monitor);
        _captureItem.Closed += CaptureItemClosed;
        _framePool = Direct3D11CaptureFramePool.CreateFreeThreaded(
            _direct3DDevice,
            DirectXPixelFormat.B8G8R8A8UIntNormalized,
            3,
            _captureItem.Size);
        _framePool.FrameArrived += FrameArrived;
        _captureSession = _framePool.CreateCaptureSession(_captureItem);
        _captureSession.IsCursorCaptureEnabled = true;
        _captureSession.StartCapture();
    }

    public void UpdateProfile(int targetFps, int maxWidth)
    {
        Volatile.Write(ref _targetFps, Math.Clamp(targetFps, 30, 60));
        Volatile.Write(ref _maxWidth, maxWidth <= 0 ? 3840 : Math.Clamp(maxWidth, 960, 3840));
    }

    public void CompleteFrameRequest(in FrameRequest request)
    {
        lock (_frameGate)
        {
            if (_latestFrame is null) return;
            _latestFrame.Complete(request);
            Interlocked.Increment(ref _submittedFrames);
        }
    }

    private async void FrameArrived(Direct3D11CaptureFramePool sender, object args)
    {
        if (_disposed || Interlocked.Exchange(ref _frameCopyActive, 1) != 0) return;
        var epoch = Volatile.Read(ref _captureEpoch);
        try
        {
            var fps = Volatile.Read(ref _targetFps);
            var now = Environment.TickCount64;
            if (now - Interlocked.Read(ref _lastFrameTicks) < Math.Max(1, 1_000 / fps)) return;
            Interlocked.Exchange(ref _lastFrameTicks, now);

            using var frame = sender.TryGetNextFrame();
            if (frame is null) return;
            using var surfaceCopy = await SoftwareBitmap.CreateCopyFromSurfaceAsync(frame.Surface);
            using var bgra = surfaceCopy.BitmapPixelFormat == BitmapPixelFormat.Bgra8
                ? null
                : SoftwareBitmap.Convert(surfaceCopy, BitmapPixelFormat.Bgra8, BitmapAlphaMode.Premultiplied);
            var bitmap = bgra ?? surfaceCopy;
            var sourceBytes = checked(bitmap.PixelWidth * bitmap.PixelHeight * 4);
            var buffer = new Windows.Storage.Streams.Buffer((uint)sourceBytes);
            bitmap.CopyToBuffer(buffer);
            var source = new byte[sourceBytes];
            using (var reader = DataReader.FromBuffer(buffer)) reader.ReadBytes(source);
            var scaled = NativeArgbFrame.Scale(source, bitmap.PixelWidth, bitmap.PixelHeight, Volatile.Read(ref _maxWidth));

            lock (_frameGate)
            {
                if (_disposed || epoch != Volatile.Read(ref _captureEpoch)) { scaled.Dispose(); return; }
                var previous = _latestFrame;
                _latestFrame = scaled;
                previous?.Dispose();
            }
            Interlocked.Exchange(ref _copyFailures, 0);
        }
        catch (Exception error)
        {
            // Async callbacks may finish after a monitor switch or disposal. Never
            // let that expected race become an unhandled async-void exception.
            if (!_disposed && epoch == Volatile.Read(ref _captureEpoch) && Interlocked.Increment(ref _copyFailures) >= 5)
                Volatile.Write(ref _failureDetail, $"Windows Graphics Capture repeatedly failed: {error.Message}");
        }
        finally
        {
            Volatile.Write(ref _frameCopyActive, 0);
        }
    }

    public void Suspend()
    {
        StopCaptureSession();
        Interlocked.Exchange(ref _submittedFrames, 0);
        Volatile.Write(ref _failureDetail, null);
    }

    private void StopCaptureSession()
    {
        Interlocked.Increment(ref _captureEpoch);
        if (_captureItem is not null) _captureItem.Closed -= CaptureItemClosed;
        if (_framePool is not null) _framePool.FrameArrived -= FrameArrived;
        _captureSession?.Dispose();
        _framePool?.Dispose();
        _captureSession = null;
        _framePool = null;
        _captureItem = null;
        lock (_frameGate)
        {
            _latestFrame?.Dispose();
            _latestFrame = null;
        }
    }

    private void CaptureItemClosed(GraphicsCaptureItem sender, object args)
    {
        if (!_disposed && ReferenceEquals(sender, _captureItem))
            Volatile.Write(ref _failureDetail, "The captured display was disconnected or closed.");
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        StopCaptureSession();
        if (_direct3DDevice is IDisposable disposable) disposable.Dispose();
    }

    private static GraphicsCaptureItem CreateCaptureItemForMonitor(IntPtr monitor)
    {
        var className = "Windows.Graphics.Capture.GraphicsCaptureItem";
        var itemGuid = new Guid("79C3F95B-31F7-4EC2-A464-632EF5D30760");
        var interopGuid = typeof(IGraphicsCaptureItemInterop).GUID;
        _ = WindowsCreateString(className, className.Length, out var classId);
        try
        {
            ThrowIfFailed(RoGetActivationFactory(classId, interopGuid, out var factoryPointer));
            try
            {
#pragma warning disable SYSLIB1099
                var factory = (IGraphicsCaptureItemInterop)Marshal.GetObjectForIUnknown(factoryPointer);
#pragma warning restore SYSLIB1099
                ThrowIfFailed(factory.CreateForMonitor(monitor, itemGuid, out var itemPointer));
                try
                {
                    return MarshalInterface<GraphicsCaptureItem>.FromAbi(itemPointer);
                }
                finally { Marshal.Release(itemPointer); }
            }
            finally { Marshal.Release(factoryPointer); }
        }
        finally { WindowsDeleteString(classId); }
    }

    private static IDirect3DDevice CreateDirect3DDevice()
    {
        const uint d3d11SdkVersion = 7;
        const uint bgraSupport = 0x20;
        ThrowIfFailed(D3D11CreateDevice(IntPtr.Zero, 1, IntPtr.Zero, bgraSupport, IntPtr.Zero, 0, d3d11SdkVersion, out var device, out _, out var context));
        try
        {
            var dxgiDeviceGuid = new Guid("54EC77FA-1377-44E6-8C32-88FD5F44C84C");
            ThrowIfFailed(Marshal.QueryInterface(device, in dxgiDeviceGuid, out var dxgiDevice));
            try
            {
                ThrowIfFailed(CreateDirect3D11DeviceFromDXGIDevice(dxgiDevice, out var inspectable));
                try
                {
                    return MarshalInterface<IDirect3DDevice>.FromAbi(inspectable);
                }
                finally { Marshal.Release(inspectable); }
            }
            finally { Marshal.Release(dxgiDevice); }
        }
        finally
        {
            if (context != IntPtr.Zero) Marshal.Release(context);
            if (device != IntPtr.Zero) Marshal.Release(device);
        }
    }

    private static void ThrowIfFailed(int result)
    {
        if (result < 0) Marshal.ThrowExceptionForHR(result);
    }

    [ComImport, Guid("3628E81B-3CAC-4C60-B7F4-23CE0E0C3356"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IGraphicsCaptureItemInterop
    {
        [PreserveSig] int CreateForWindow(IntPtr window, in Guid iid, out IntPtr result);
        [PreserveSig] int CreateForMonitor(IntPtr monitor, in Guid iid, out IntPtr result);
    }

    [LibraryImport("combase.dll", StringMarshalling = StringMarshalling.Utf16)]
    private static partial int WindowsCreateString(string sourceString, int length, out IntPtr value);

    [LibraryImport("combase.dll")]
    private static partial int WindowsDeleteString(IntPtr value);

    [LibraryImport("combase.dll")]
    private static partial int RoGetActivationFactory(IntPtr classId, in Guid iid, out IntPtr factory);

    [LibraryImport("d3d11.dll")]
    private static partial int D3D11CreateDevice(
        IntPtr adapter, int driverType, IntPtr software, uint flags, IntPtr featureLevels,
        uint featureLevelCount, uint sdkVersion, out IntPtr device, out uint selectedFeatureLevel, out IntPtr immediateContext);

    [LibraryImport("d3d11.dll")]
    private static partial int CreateDirect3D11DeviceFromDXGIDevice(IntPtr dxgiDevice, out IntPtr graphicsDevice);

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
                    output[destination] = source[input];
                    output[destination + 1] = source[input + 1];
                    output[destination + 2] = source[input + 2];
                    output[destination + 3] = source[input + 3];
                }
            }
            return new NativeArgbFrame(output, targetWidth, targetHeight);
        }

        public void Complete(in FrameRequest request)
        {
            var frame = new Argb32VideoFrame
            {
                data = _pin.AddrOfPinnedObject(),
                width = (uint)Width,
                height = (uint)Height,
                stride = Width * 4,
            };
            request.CompleteRequest(frame);
        }

        public void Dispose()
        {
            if (_pin.IsAllocated) _pin.Free();
        }
    }
}
