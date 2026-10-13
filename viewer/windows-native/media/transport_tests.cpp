#include "media_chain.hpp"
#include "receive_description.hpp"
#include <chrono>
#include <condition_variable>
#include <iostream>
#include <mutex>
#include <stdexcept>
#include <thread>

using namespace std::chrono_literals;
template<class P> static void waitFor(P condition,const char* message) {
    auto deadline=std::chrono::steady_clock::now()+10s;
    while(!condition()) {
        if(std::chrono::steady_clock::now()>=deadline)throw std::runtime_error(message);
        std::this_thread::sleep_for(20ms);
    }
}

// Actual ICE/DTLS/SRTP between two local peers. This verifies packaged libnice
// media transport and our handler chain, not GPU decoding or Cloudflare access.
static void transfer() {
    rtc::Configuration config;config.disableAutoNegotiation=true;config.forceMediaTransport=true;
    auto sender=std::make_shared<rtc::PeerConnection>(config);
    auto receiver=std::make_shared<rtc::PeerConnection>(config);
    rtc::Description::Video video("video",rtc::Description::Direction::SendOnly);
    video.addVP8Codec(96);video.addRtxCodec(97,96,90000);
    video.addVP9Codec(98);video.addRtxCodec(99,98,90000);
    video.addH264Codec(100);video.addRtxCodec(101,100,90000);
    video.addSSRC(42,"relaydesk-test","stream","video");
    auto output=sender->addTrack(video);
    auto rtp=std::make_shared<rtc::RtpPacketizationConfig>(42,"relaydesk-test",100,90000);
    rtp->sequenceNumber=65532; // The fragmented frame crosses the 16-bit sequence boundary.
    output->setMediaHandler(std::make_shared<rtc::H264RtpPacketizer>(rtc::NalUnit::Separator::StartSequence,rtp,500));
    sender->setLocalDescription(rtc::Description::Type::Offer);
    waitFor([&]{return sender->gatheringState()==rtc::PeerConnection::GatheringState::Complete;},"Sender ICE gathering timed out");
    auto offer=sender->localDescription().value();
    auto media=h264ReceiveDescription(*std::get<rtc::Description::Media*>(offer.media(0)));
    auto input=receiver->addTrack(media);input->setMediaHandler(createH264ReceivingHandler());
    struct Result {std::mutex mutex;std::condition_variable ready;rtc::binary bytes;};
    auto result=std::make_shared<Result>();
    input->onFrame([result](rtc::binary bytes,rtc::FrameInfo){
        {std::lock_guard lock(result->mutex);result->bytes=std::move(bytes);}result->ready.notify_all();
    });
    receiver->setRemoteDescription(offer);receiver->setLocalDescription(rtc::Description::Type::Answer);
    waitFor([&]{return receiver->gatheringState()==rtc::PeerConnection::GatheringState::Complete;},"Receiver ICE gathering timed out");
    sender->setRemoteDescription(receiver->localDescription().value());
    waitFor([&]{return output->isOpen()&&input->isOpen();},"Local ICE/DTLS media connection timed out");
    rtc::binary frame(5000,rtc::byte{0xa5});
    frame[0]=rtc::byte{0};frame[1]=rtc::byte{0};frame[2]=rtc::byte{0};frame[3]=rtc::byte{1};frame[4]=rtc::byte{0x65};
    output->sendFrame(frame,rtc::FrameInfo(uint32_t{90000}));
    {
        std::unique_lock lock(result->mutex);
        if(!result->ready.wait_for(lock,5s,[&]{return !result->bytes.empty();}))throw std::runtime_error("No H.264 frame received over SRTP");
        if(result->bytes!=frame)throw std::runtime_error("Fragmented H.264 frame changed across RTP transport");
    }
    input->resetCallbacks();sender->close();receiver->close();
}
int main() {
    try {transfer();transfer();std::cout<<"Native ICE/DTLS/SRTP H.264 transfer and reopen passed.\n";return 0;}
    catch(const std::exception& error){std::cerr<<error.what()<<'\n';return 1;}
}
