#pragma once
#include <cstddef>
#include <utility>
#include <vector>

// Keep parameter sets across IDR requests and decoder resets. A publisher may
// send them in separate access units; those units cannot be decoded alone.
class H264Configuration {
    using Bytes = std::vector<std::byte>;
    Bytes sps, pps;
    static size_t prefix(const Bytes& b, size_t at) {
        if (at + 3 > b.size() || b[at] != std::byte{0} || b[at+1] != std::byte{0}) return 0;
        if (b[at+2] == std::byte{1}) return 3;
        return at + 4 <= b.size() && b[at+2] == std::byte{0} && b[at+3] == std::byte{1} ? 4 : 0;
    }
public:
    struct Info { bool idr=false, slice=false, hasSps=false, hasPps=false; };
    Info inspect(const Bytes& b) {
        Info info;
        for (size_t at=0; at<b.size();) {
            size_t length=prefix(b,at);
            if (!length || at+length>=b.size()) { ++at; continue; }
            size_t end=at+length+1;
            while (end<b.size() && !prefix(b,end)) ++end;
            int type=std::to_integer<int>(b[at+length]) & 31;
            info.idr |= type==5;
            info.slice |= type==1 || type==5;
            info.hasSps |= type==7;
            info.hasPps |= type==8;
            if ((type==7 || type==8) && end-at<=65536) {
                auto& saved=type==7?sps:pps;
                saved.assign(b.begin()+at,b.begin()+end);
            }
            at=end;
        }
        return info;
    }
    void prependMissing(Bytes& bytes,const Info& info) const {
        if(!info.idr || ((info.hasSps || sps.empty()) && (info.hasPps || pps.empty()))) return;
        Bytes joined;
        joined.reserve(bytes.size()+sps.size()+pps.size());
        if(!info.hasSps)joined.insert(joined.end(),sps.begin(),sps.end());
        if(!info.hasPps)joined.insert(joined.end(),pps.begin(),pps.end());
        joined.insert(joined.end(),bytes.begin(),bytes.end());
        bytes=std::move(joined);
    }
};
