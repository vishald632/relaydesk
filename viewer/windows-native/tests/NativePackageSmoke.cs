using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
public static class ViewerPackageSmoke {
  [DllImport("kernel32", EntryPoint="LoadLibraryExW", CharSet=CharSet.Unicode, SetLastError=true)]
  static extern IntPtr LoadLibraryEx(string file, IntPtr reserved, uint flags);
  [DllImport("kernel32", SetLastError=true)] static extern IntPtr GetProcAddress(IntPtr module, string name);
  [DllImport("kernel32")] static extern bool FreeLibrary(IntPtr module);
  [DllImport("user32", EntryPoint="CreateWindowExW", CharSet=CharSet.Unicode, SetLastError=true)]
  static extern IntPtr CreateWindowEx(uint ex, string cls, string title, uint style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr param);
  [DllImport("user32")] static extern bool DestroyWindow(IntPtr window);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl, CharSet=CharSet.Ansi)]
  delegate IntPtr Create(IntPtr window, [MarshalAs(UnmanagedType.LPUTF8Str)] string settings, StringBuilder error, int capacity);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl, CharSet=CharSet.Ansi)]
  delegate int Status(IntPtr receiver, int includeSdp, StringBuilder buffer, int capacity);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl, CharSet=CharSet.Ansi)]
  delegate int Offer(IntPtr receiver, [MarshalAs(UnmanagedType.LPUTF8Str)] string sdp, StringBuilder error, int capacity);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate void Destroy(IntPtr receiver);
  public static void Verify(string file, string mixedCodecOffer) {
    // Resolve dependencies from the installed DLL directory, not the build tool's PATH.
    var library = LoadLibraryEx(file, IntPtr.Zero, 0x1100);
    if (library == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error(), "The installed media DLL or a dependency could not load.");
    IntPtr window = IntPtr.Zero;
    try {
      foreach (var name in new[]{"rdv_create","rdv_offer","rdv_status","rdv_keyframe","rdv_bitrate","rdv_destroy"})
        if (GetProcAddress(library, name) == IntPtr.Zero) throw new InvalidOperationException("Missing media export: " + name);
      var create = Marshal.GetDelegateForFunctionPointer<Create>(GetProcAddress(library, "rdv_create"));
      var status = Marshal.GetDelegateForFunctionPointer<Status>(GetProcAddress(library, "rdv_status"));
      var destroy = Marshal.GetDelegateForFunctionPointer<Destroy>(GetProcAddress(library, "rdv_destroy"));
      var offer = Marshal.GetDelegateForFunctionPointer<Offer>(GetProcAddress(library, "rdv_offer"));
      window = CreateWindowEx(0, "STATIC", "Viewer package smoke test", 0, 0, 0, 64, 64, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
      if (window == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
      for (int i=0; i<3; i++) {
        var error = new StringBuilder(2048);
        // No remote ICE server or live peer. The fixture verifies SDP handling
        // in the installed DLL without claiming a live SFU/decoder test.
        var receiver = create(window, "{\"iceServers\":[],\"softwareOnly\":true}", error, error.Capacity);
        if (receiver == IntPtr.Zero) throw new InvalidOperationException("Receiver initialization failed: " + error);
        try {
          if (i > 0 && offer(receiver, mixedCodecOffer, error, error.Capacity) != 0)
            throw new InvalidOperationException("Installed receiver rejected mixed-codec offer: " + error);
          var result = new StringBuilder(8192);
          if (status(receiver, 0, result, result.Capacity) != 0 || !result.ToString().Contains("\"state\""))
            throw new InvalidOperationException("Native receiver status failed.");
        } finally { destroy(receiver); }
      }
    } finally {
      if (window != IntPtr.Zero) DestroyWindow(window);
      FreeLibrary(library);
    }
  }
}
