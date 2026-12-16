# The distributed viewer is a Release build. Do not compile/store duplicate
# Debug versions of FFmpeg, OpenSSL, GLib and the other media dependencies.
set(VCPKG_TARGET_ARCHITECTURE x64)
set(VCPKG_CRT_LINKAGE dynamic)
set(VCPKG_LIBRARY_LINKAGE dynamic)
set(VCPKG_BUILD_TYPE release)
