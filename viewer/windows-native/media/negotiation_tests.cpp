#include "receive_description.hpp"
#include <algorithm>
#include <fstream>
#include <iostream>
#include <iterator>

static void require(bool value, const char* message) {
    if (!value) throw std::runtime_error(message);
}

int main() {
    try {
        std::ifstream file(RTP_FIXTURE_FILE);
        require(file.good(), "Codec negotiation fixture could not be opened");
        std::string sdp((std::istreambuf_iterator<char>(file)), std::istreambuf_iterator<char>());
        rtc::Description offer(sdp, "offer");
        const auto& remote = *std::get<rtc::Description::Media*>(offer.media(0));
        // Confirm the fixture exercises the library's dependent removal that
        // caused the production failure, rather than a single-codec happy path.
        auto dependency = remote;
        dependency.removeRtpMap(96);
        require(!dependency.hasPayloadType(97), "Fixture did not exercise VP8/RTX dependent removal");

        const auto selected = h264ReceiveDescription(remote);
        require(selected.payloadTypes() == std::vector<int>({100,102}), "H.264 IDs or preference order changed");
        require(selected.direction() == rtc::Description::Direction::RecvOnly, "Receiver direction changed");
        require(selected.mid() == remote.mid(), "Receiver MID changed");
        require(selected.getSSRCs().empty(), "Receiver advertised publisher SSRCs");
        const auto attributes = selected.attributes();
        require(std::none_of(attributes.begin(), attributes.end(), [](const auto& attribute) {
            return attribute.rfind("ssrc-group:", 0) == 0 || attribute.rfind("msid:", 0) == 0;
        }), "Receiver retained publisher source attributes");
        const auto remoteAttributes = remote.attributes();
        require(std::find(remoteAttributes.begin(), remoteAttributes.end(), "ssrc-group:FID 42 43") != remoteAttributes.end(),
            "Fixture did not exercise publisher source groups");
        for (int pt : selected.payloadTypes()) {
            require(selected.rtpMap(pt)->fmtps == remote.rtpMap(pt)->fmtps, "H.264 parameters were lost");
            require(selected.rtpMap(pt)->rtcpFbs == remote.rtpMap(pt)->rtcpFbs, "RTCP feedback was lost");
        }
        require(remote.payloadTypes().size() == 8 && remote.hasSSRC(42), "Original SFU offer was mutated");

        rtc::Description::Video rtxFirst("video", rtc::Description::Direction::SendOnly);
        rtxFirst.addRtxCodec(97,96,90000); rtxFirst.addVP8Codec(96);
        rtxFirst.addRtxCodec(101,100,90000); rtxFirst.addH264Codec(100);
        require(h264ReceiveDescription(rtxFirst).payloadTypes() == std::vector<int>({100}), "RTX-first offer failed");
        rtc::Description::Video h264Only("video", rtc::Description::Direction::SendOnly);
        h264Only.addH264Codec(110);
        require(h264ReceiveDescription(h264Only).payloadTypes() == std::vector<int>({110}), "H.264-only offer regressed");

        auto unsupported = remote;
        unsupported.removeRtpMap(100); unsupported.removeRtpMap(102);
        bool rejected = false;
        try { h264ReceiveDescription(unsupported); }
        catch (const std::runtime_error& error) { rejected = std::string(error.what()).find("not sending H.264") != std::string::npos; }
        require(rejected, "Unsupported offer did not produce the actionable codec error");
        std::cout << "Mixed-codec/RTX selection, H.264 profiles, ordering and unsupported-codec errors passed.\n";
        return 0;
    } catch (const std::exception& error) { std::cerr << error.what() << '\n'; return 1; }
}
