# Native viewer dependencies

Native libraries are dynamically linked and their installed copyright/license notices are copied
from the pinned vcpkg tree into every viewer package. Preserve that directory when distributing.

- libdatachannel 0.24.6: https://github.com/paullouisageneau/libdatachannel (MPL-2.0).
- libnice: https://gitlab.freedesktop.org/libnice/libnice (see its LGPL/MPL notices).
- FFmpeg: https://ffmpeg.org (LGPL build; GPL and nonfree features are not enabled here).
- GLib, OpenSSL, libSRTP, usrsctp, plog and nlohmann-json: corresponding notices in the package.
- Microsoft .NET Desktop Runtime and Visual C++ redistributable: Microsoft distribution terms.

Exact dependency versions/ports: vcpkg commit e456309491fd875487bf02b8a0dca76c1b1b00cc.
The libdatachannel overlay is the upstream vcpkg port with USE_NICE enabled and libnice replacing
libjuice. Its original Microsoft MIT notice is retained beside the overlay. The source archive hashes,
patches and build settings are in that port and the pinned vcpkg tree. These enable a reproducible
source retrieval path; retain/provide the applicable corresponding sources and notices when distributing
binaries, and permit replacement of LGPL dynamic libraries. No installer should impose restrictions
that conflict with those licenses. H.264 patent obligations are separate from copyright licenses.

Primary implementation references:
- https://github.com/paullouisageneau/libdatachannel/blob/v0.24.6/include/rtc/track.hpp
- https://github.com/paullouisageneau/libdatachannel/blob/v0.24.6/include/rtc/h264rtpdepacketizer.hpp
- https://github.com/paullouisageneau/libdatachannel/blob/v0.24.6/include/rtc/rtcpreceivingsession.hpp
- https://github.com/FFmpeg/FFmpeg/blob/master/libavutil/hwcontext_d3d11va.h
- https://developers.cloudflare.com/realtime/sfu/get-started/connection-patterns/
