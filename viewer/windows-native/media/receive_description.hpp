#pragma once
#include <rtc/rtc.hpp>
#include <stdexcept>
#include <vector>

inline rtc::Description::Media h264ReceiveDescription(const rtc::Description::Media& remote) {
    auto media = remote.reciprocate();
    media.setDirection(rtc::Description::Direction::RecvOnly);
    // reciprocate() clears ssrc: lines, but libdatachannel 0.24.6 retains
    // ssrc-group and media-level msid attributes. A receive-only answer must
    // not advertise the publisher's stream or dangling RTX source groups.
    for (const auto& attribute : media.attributes())
        if (attribute.rfind("ssrc-group:", 0) == 0 || attribute.rfind("msid:", 0) == 0)
            media.removeAttribute(attribute);
    std::vector<int> unsupported;
    bool hasH264 = false;
    // Inspect the complete offer before mutating it. removeRtpMap also removes
    // dependent RTX payloads, so looking them up during removal can throw
    // "rtpmap not found" even though the original offer was valid.
    for (int pt : media.payloadTypes()) {
        if (!media.hasPayloadType(pt)) { unsupported.push_back(pt); continue; }
        const auto* map = media.rtpMap(pt);
        if (map->format == "H264" || map->format == "h264") hasH264 = true;
        else unsupported.push_back(pt);
    }
    if (!hasH264)
        throw std::runtime_error("This publisher is not sending H.264. Use the browser viewer for this device.");
    // Removing an already-removed dependent payload is safe. Retain original
    // H.264 payload IDs, fmtp profiles and RTCP feedback; do not rewrite SDP.
    for (int pt : unsupported) media.removeRtpMap(pt);
    return media;
}
