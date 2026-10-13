#pragma once
#include <rtc/rtc.hpp>
#include <memory>

inline std::shared_ptr<rtc::MediaHandler> createH264ReceivingHandler() {
    auto depacketizer=std::make_shared<rtc::H264RtpDepacketizer>();
    // libdatachannel runs incoming handlers from the end of the chain.
    // RTCP sees RTP headers before depacketization removes them.
    depacketizer->addToChain(std::make_shared<rtc::RtcpReceivingSession>());
    return depacketizer;
}
