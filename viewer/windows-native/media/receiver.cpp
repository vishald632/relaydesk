#include <windows.h>
#include <d3d11.h>
#include <d3d11_4.h>
#include <dxgi1_2.h>
#include <wrl/client.h>
#include <rtc/rtc.hpp>
#include <nlohmann/json.hpp>
extern "C" {
#include <libavcodec/avcodec.h>
#include <libavutil/hwcontext.h>
#include <libavutil/hwcontext_d3d11va.h>
#include <libswscale/swscale.h>
}
#include <algorithm>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstring>
#include <deque>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <thread>

using Microsoft::WRL::ComPtr;
using json = nlohmann::json;
using Clock = std::chrono::steady_clock;
static void check(HRESULT hr, const char* operation) {
    if (FAILED(hr)) throw std::runtime_error(std::string(operation) + " failed (HRESULT " + std::to_string(static_cast<unsigned long>(hr)) + ").");
}
static void copyText(const std::string& value, char* buffer, int capacity) {
    if (!buffer || capacity <= 0) return;
    auto n = std::min(value.size(), static_cast<size_t>(capacity - 1));
    memcpy(buffer, value.data(), n); buffer[n] = 0;
}

// FFmpeg owns codec buffers; D3D video processing presents GPU-decoded NV12
// without readback. Software decoding uses a bounded NV12 upload fallback.
class VideoRenderer {
    HWND window;
    ComPtr<ID3D11Device> device;
    ComPtr<ID3D11DeviceContext> context;
    ComPtr<ID3D11VideoDevice> videoDevice;
    ComPtr<ID3D11VideoContext> videoContext;
    ComPtr<IDXGISwapChain1> swap;
    ComPtr<ID3D11VideoProcessorEnumerator> enumerator;
    ComPtr<ID3D11VideoProcessor> processor;
    ComPtr<ID3D11Texture2D> upload;
    AVCodecContext* decoder = nullptr;
    AVFrame* frame = nullptr;
    AVPacket* packet = nullptr;
    SwsContext* scaler = nullptr;
    std::vector<uint8_t> nv12;
    UINT clientWidth = 0, clientHeight = 0;
    int sourceWidth = 0, sourceHeight = 0;
    bool hardwareAllowed;
    static AVPixelFormat format(AVCodecContext* ctx, const AVPixelFormat* formats) {
        if (ctx->hw_device_ctx) for (auto f = formats; *f != AV_PIX_FMT_NONE; ++f)
            if (*f == AV_PIX_FMT_D3D11) return *f;
        for (auto f = formats; *f != AV_PIX_FMT_NONE; ++f)
            if (*f == AV_PIX_FMT_YUV420P || *f == AV_PIX_FMT_NV12) return *f;
        return AV_PIX_FMT_NONE;
    }
public:
    bool hardware = false;
    VideoRenderer(HWND hwnd, bool allowHardware) : window(hwnd), hardwareAllowed(allowHardware) {}
    void initialize() {
        UINT flags = D3D11_CREATE_DEVICE_BGRA_SUPPORT | D3D11_CREATE_DEVICE_VIDEO_SUPPORT;
        auto hr = D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr, flags, nullptr, 0, D3D11_SDK_VERSION, &device, nullptr, &context);
        if (FAILED(hr)) {
            hardwareAllowed = false;
            check(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_WARP, nullptr, flags, nullptr, 0, D3D11_SDK_VERSION, &device, nullptr, &context), "Create D3D device");
        }
        ComPtr<ID3D11Multithread> threading;
        if (SUCCEEDED(context.As(&threading))) threading->SetMultithreadProtected(TRUE);
        check(device.As(&videoDevice), "D3D video device");
        check(context.As(&videoContext), "D3D video context");
        ComPtr<IDXGIDevice> dxgi; check(device.As(&dxgi), "DXGI device");
        ComPtr<IDXGIAdapter> adapter; check(dxgi->GetAdapter(&adapter), "DXGI adapter");
        ComPtr<IDXGIFactory2> factory; check(adapter->GetParent(IID_PPV_ARGS(&factory)), "DXGI factory");
        RECT rect{}; GetClientRect(window, &rect);
        clientWidth = std::max<LONG>(1, rect.right); clientHeight = std::max<LONG>(1, rect.bottom);
        DXGI_SWAP_CHAIN_DESC1 desc{};
        desc.Width = clientWidth; desc.Height = clientHeight; desc.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
        desc.SampleDesc.Count = 1; desc.BufferUsage = DXGI_USAGE_RENDER_TARGET_OUTPUT;
        desc.BufferCount = 2; desc.SwapEffect = DXGI_SWAP_EFFECT_FLIP_SEQUENTIAL;
        check(factory->CreateSwapChainForHwnd(device.Get(), window, &desc, nullptr, nullptr, &swap), "Create native display");
        factory->MakeWindowAssociation(window, DXGI_MWA_NO_ALT_ENTER);
        const AVCodec* codec = avcodec_find_decoder(AV_CODEC_ID_H264);
        if (!codec) throw std::runtime_error("The H.264 decoder is missing.");
        decoder = avcodec_alloc_context3(codec);
        if (!decoder) throw std::bad_alloc();
        decoder->get_format = format;
        decoder->flags |= AV_CODEC_FLAG_LOW_DELAY;
        decoder->thread_count = 1;
        decoder->max_pixels = 4096LL * 4096;
        if (hardwareAllowed) {
            AVBufferRef* ref = av_hwdevice_ctx_alloc(AV_HWDEVICE_TYPE_D3D11VA);
            if (ref) {
                auto hw = reinterpret_cast<AVD3D11VADeviceContext*>(reinterpret_cast<AVHWDeviceContext*>(ref->data)->hwctx);
                hw->device = device.Get(); hw->device->AddRef();
                if (av_hwdevice_ctx_init(ref) >= 0) decoder->hw_device_ctx = av_buffer_ref(ref);
                av_buffer_unref(&ref);
            }
        }
        if (avcodec_open2(decoder, codec, nullptr) < 0) throw std::runtime_error("Cannot open H.264 decoder.");
        frame = av_frame_alloc(); packet = av_packet_alloc();
        if (!frame || !packet) throw std::bad_alloc();
    }
    ~VideoRenderer() {
        av_packet_free(&packet); av_frame_free(&frame); avcodec_free_context(&decoder);
        sws_freeContext(scaler);
    }
    void present(AVFrame* input) {
        if (input->width < 2 || input->height < 2 || input->width > 4096 || input->height > 4096)
            throw std::runtime_error("Video resolution is outside the supported 4096 pixel limit.");
        RECT rect{}; GetClientRect(window, &rect);
        if (rect.right <= 0 || rect.bottom <= 0 || IsIconic(GetAncestor(window, GA_ROOT))) return;
        if (clientWidth != static_cast<UINT>(rect.right) || clientHeight != static_cast<UINT>(rect.bottom)) {
            context->ClearState();
            clientWidth = rect.right; clientHeight = rect.bottom;
            check(swap->ResizeBuffers(0, clientWidth, clientHeight, DXGI_FORMAT_UNKNOWN, 0), "Resize display");
            enumerator.Reset(); processor.Reset();
        }
        if (!enumerator || sourceWidth != input->width || sourceHeight != input->height) {
            sourceWidth = input->width; sourceHeight = input->height; upload.Reset();
            D3D11_VIDEO_PROCESSOR_CONTENT_DESC desc{};
            desc.InputFrameFormat = D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE;
            desc.InputFrameRate = {60, 1}; desc.OutputFrameRate = {60, 1};
            desc.InputWidth = sourceWidth; desc.InputHeight = sourceHeight;
            desc.OutputWidth = clientWidth; desc.OutputHeight = clientHeight;
            desc.Usage = D3D11_VIDEO_USAGE_PLAYBACK_NORMAL;
            enumerator.Reset(); processor.Reset();
            check(videoDevice->CreateVideoProcessorEnumerator(&desc, &enumerator), "Create video processor enumerator");
            check(videoDevice->CreateVideoProcessor(enumerator.Get(), 0, &processor), "Create video processor");
        }
        ID3D11Texture2D* texture;
        UINT slice = 0;
        hardware = input->format == AV_PIX_FMT_D3D11;
        if (hardware) {
            texture = reinterpret_cast<ID3D11Texture2D*>(input->data[0]);
            slice = static_cast<UINT>(reinterpret_cast<uintptr_t>(input->data[1]));
        } else {
            int w = (sourceWidth + 1) & ~1, h = (sourceHeight + 1) & ~1;
            if (!upload) {
                D3D11_TEXTURE2D_DESC desc{}; desc.Width = w; desc.Height = h;
                desc.MipLevels = 1; desc.ArraySize = 1; desc.Format = DXGI_FORMAT_NV12;
                desc.SampleDesc.Count = 1; desc.Usage = D3D11_USAGE_DEFAULT;
                desc.BindFlags = D3D11_BIND_SHADER_RESOURCE;
                check(device->CreateTexture2D(&desc, nullptr, &upload), "Create software upload texture");
            }
            nv12.resize(static_cast<size_t>(w) * h * 3 / 2);
            uint8_t* planes[4] = {nv12.data(), nv12.data() + static_cast<size_t>(w) * h, nullptr, nullptr};
            int strides[4] = {w,w,0,0};
            scaler = sws_getCachedContext(scaler, sourceWidth, sourceHeight, static_cast<AVPixelFormat>(input->format),
                sourceWidth, sourceHeight, AV_PIX_FMT_NV12, SWS_FAST_BILINEAR, nullptr, nullptr, nullptr);
            if (!scaler || sws_scale(scaler, input->data, input->linesize, 0, sourceHeight, planes, strides) <= 0)
                throw std::runtime_error("Software video conversion failed.");
            context->UpdateSubresource(upload.Get(), 0, nullptr, nv12.data(), w, 0);
            texture = upload.Get();
        }
        D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC iv{}; iv.ViewDimension = D3D11_VPIV_DIMENSION_TEXTURE2D;
        iv.Texture2D.ArraySlice = slice;
        ComPtr<ID3D11VideoProcessorInputView> inputView;
        check(videoDevice->CreateVideoProcessorInputView(texture, enumerator.Get(), &iv, &inputView), "Create decoder surface view");
        ComPtr<ID3D11Texture2D> back; check(swap->GetBuffer(0, IID_PPV_ARGS(&back)), "Get display buffer");
        D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC ov{}; ov.ViewDimension = D3D11_VPOV_DIMENSION_TEXTURE2D;
        ComPtr<ID3D11VideoProcessorOutputView> outputView;
        check(videoDevice->CreateVideoProcessorOutputView(back.Get(), enumerator.Get(), &ov, &outputView), "Create display view");
        RECT src{0,0,sourceWidth,sourceHeight};
        double scale = std::min(clientWidth / static_cast<double>(sourceWidth), clientHeight / static_cast<double>(sourceHeight));
        LONG w = static_cast<LONG>(sourceWidth * scale), h = static_cast<LONG>(sourceHeight * scale);
        RECT dst{(static_cast<LONG>(clientWidth)-w)/2,(static_cast<LONG>(clientHeight)-h)/2,0,0}; dst.right=dst.left+w; dst.bottom=dst.top+h;
        D3D11_VIDEO_COLOR black{}; black.RGBA.A=1;
        videoContext->VideoProcessorSetOutputBackgroundColor(processor.Get(), FALSE, &black);
        videoContext->VideoProcessorSetStreamFrameFormat(processor.Get(), 0, D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE);
        videoContext->VideoProcessorSetStreamSourceRect(processor.Get(), 0, TRUE, &src);
        videoContext->VideoProcessorSetStreamDestRect(processor.Get(), 0, TRUE, &dst);
        videoContext->VideoProcessorSetStreamAutoProcessingMode(processor.Get(), 0, FALSE);
        D3D11_VIDEO_PROCESSOR_STREAM stream{}; stream.Enable=TRUE; stream.pInputSurface=inputView.Get();
        check(videoContext->VideoProcessorBlt(processor.Get(), outputView.Get(), 0, 1, &stream), "Render decoded video");
        check(swap->Present(0,0), "Present decoded video");
    }
    template<class F> void decode(const rtc::binary& bytes, F rendered) {
        av_packet_unref(packet);
        if (av_new_packet(packet, static_cast<int>(bytes.size())) < 0) throw std::bad_alloc();
        memcpy(packet->data, bytes.data(), bytes.size());
        int result = avcodec_send_packet(decoder, packet);
        if (result < 0 && result != AVERROR(EAGAIN)) throw std::runtime_error("H.264 packet decoding failed; request a new keyframe.");
        while ((result = avcodec_receive_frame(decoder, frame)) == 0) {
            present(frame); rendered(frame->width, frame->height, hardware); av_frame_unref(frame);
        }
        if (result != AVERROR(EAGAIN) && result != AVERROR_EOF)
            throw std::runtime_error("H.264 decoder could not produce a frame.");
    }
};

class Receiver : public std::enable_shared_from_this<Receiver> {
    HWND window;
    std::shared_ptr<rtc::PeerConnection> peer;
    std::shared_ptr<rtc::Track> track;
    std::mutex gate;
    std::condition_variable wake;
    std::deque<rtc::binary> queue;
    std::thread decoderThread;
    std::atomic<bool> stopping{false};
    std::string error;
    std::atomic<uint64_t> received{0}, rendered{0}, dropped{0};
    std::atomic<int> width{0}, height{0};
    std::atomic<bool> hardware{false};
    std::atomic<int> connection{0};
    Clock::time_point lastKeyframe{};
    bool softwareOnly;
    bool waitingForKeyframe = true;
    static bool hasNal(const rtc::binary& b, int type) {
        for (size_t i=0;i+4<b.size();++i) {
            if(b[i]==std::byte{0} && b[i+1]==std::byte{0} &&
              ((b[i+2]==std::byte{1} && (std::to_integer<int>(b[i+3])&31)==type) ||
              (b[i+2]==std::byte{0} && b[i+3]==std::byte{1} && (std::to_integer<int>(b[i+4])&31)==type))) return true;
        }
        return false;
    }
    void setError(const std::string& message) { std::lock_guard lock(gate); error=message; }
    void decodeLoop() {
        // Decoder/renderer are created, used and destroyed on one dedicated thread.
        // No decoder work or network blocking occurs on the WPF dispatcher.
        bool forceSoftware=softwareOnly;
        std::unique_ptr<VideoRenderer> renderer;
        while (!stopping) {
            rtc::binary frame;
            {
                std::unique_lock lock(gate);
                wake.wait(lock,[&]{return stopping || !queue.empty();});
                if (stopping) break;
                frame=std::move(queue.front()); queue.pop_front();
            }
            try {
                if(!renderer) { renderer=std::make_unique<VideoRenderer>(window,!forceSoftware); renderer->initialize(); }
                renderer->decode(frame,[&](int w,int h,bool hw){width=w;height=h;hardware=hw;rendered++;});
            } catch(const std::exception& ex) {
                renderer.reset();
                // Retry with software decoding after a GPU decode failure. Rejoin at IDR.
                if (!forceSoftware) forceSoftware=true;
                else { setError(ex.what()); connection=static_cast<int>(rtc::PeerConnection::State::Failed); break; }
                { std::lock_guard lock(gate); queue.clear(); waitingForKeyframe=true; }
                requestKeyframe();
            }
        }
    }
public:
    Receiver(HWND hwnd,bool software) : window(hwnd),softwareOnly(software) {}
    void start(const json& settings) {
        rtc::Configuration config;
        config.disableAutoNegotiation=true; config.forceMediaTransport=true; config.enableIceTcp=true;
        if(settings.value("relayOnly",false)) config.iceTransportPolicy=rtc::TransportPolicy::Relay;
        for(const auto& item:settings.at("iceServers")) {
            auto urls=item.at("urls"); if(urls.is_string()) urls=json::array({urls});
            for(const auto& url:urls) {
                rtc::IceServer server(url.get<std::string>());
                server.username=item.value("username",""); server.password=item.value("credential","");
                config.iceServers.push_back(std::move(server));
            }
        }
        peer=std::make_shared<rtc::PeerConnection>(config);
        std::weak_ptr<Receiver> weak=shared_from_this();
        peer->onStateChange([weak](rtc::PeerConnection::State state){if(auto self=weak.lock())self->connection=static_cast<int>(state);});
        decoderThread=std::thread([this]{decodeLoop();});
    }
    void offer(const std::string& sdp) {
        if(track) throw std::runtime_error("This receiving session already negotiated. Reconnect with a new session.");
        rtc::Description description(sdp,"offer");
        for(int i=0;i<description.mediaCount();++i) {
            auto entry=description.media(i);
            if(!std::holds_alternative<rtc::Description::Media*>(entry)) continue;
            auto remote=std::get<rtc::Description::Media*>(entry);
            if(remote->type()!="video") continue;
            auto media=remote->reciprocate();
            media.setDirection(rtc::Description::Direction::RecvOnly);
            for(auto pt:media.payloadTypes()) {
                auto map=media.rtpMap(pt);
                if(!map || (map->format!="H264" && map->format!="h264")) media.removeRtpMap(pt);
            }
            if(media.payloadTypes().empty()) throw std::runtime_error("This publisher is not sending H.264. Use the browser viewer for this device.");
            track=peer->addTrack(media);
            track->setMediaHandler(std::make_shared<rtc::H264RtpDepacketizer>());
            track->chainMediaHandler(std::make_shared<rtc::RtcpReceivingSession>());
            std::weak_ptr<Receiver> weak=shared_from_this();
            track->onOpen([weak]{if(auto self=weak.lock()) self->requestKeyframe();});
            track->onFrame([weak](rtc::binary bytes,rtc::FrameInfo){
                if(auto self=weak.lock()) {
                    if(self->stopping || bytes.empty() || bytes.size()>8*1024*1024) return;
                    self->received+=bytes.size();
                    bool request=false;
                    {
                        std::lock_guard lock(self->gate);
                        if(self->queue.size()>=6){self->dropped+=self->queue.size();self->queue.clear();self->waitingForKeyframe=true;}
                        bool keyframe=hasNal(bytes,5);
                        // Some publishers send SPS/PPS separately before the IDR.
                        // Feed parameter sets while waiting; do not lose decoder configuration.
                        bool parameters=hasNal(bytes,7)||hasNal(bytes,8);
                        if(self->waitingForKeyframe && !keyframe && !parameters){self->dropped++;request=true;}
                        else {if(keyframe)self->waitingForKeyframe=false;self->queue.push_back(std::move(bytes));}
                    }
                    self->wake.notify_one();
                    if(request)self->requestKeyframe();
                }
            });
            break;
        }
        if(!track) throw std::runtime_error("SFU offer has no supported video track.");
        peer->setRemoteDescription(description);
        peer->setLocalDescription(rtc::Description::Type::Answer);
    }
    void requestKeyframe() {
        { std::lock_guard lock(gate); if(Clock::now()-lastKeyframe<std::chrono::seconds(1))return;lastKeyframe=Clock::now(); }
        if(track && track->isOpen())track->requestKeyframe();
    }
    void bitrate(unsigned value) { if(track && track->isOpen())track->requestBitrate(std::clamp(value,300000u,20000000u)); }
    json status(bool includeSdp) {
        json data={{"state",connection.load()},{"width",width.load()},{"height",height.load()},
            {"frames",rendered.load()},{"bytes",received.load()},{"droppedFrames",dropped.load()},
            {"decoder",hardware?"D3D11 hardware":"software"},{"path","Cloudflare SFU"},{"rttMs",nullptr},{"packetLoss",nullptr}};
        { std::lock_guard lock(gate); data["error"]=error; }
        if(peer) {
            // libdatachannel's RTT counter is SCTP RTT, not video latency. Do not report it as media latency.
            rtc::Candidate local,remote;
            if(peer->getSelectedCandidatePair(&local,&remote) && local.type()==rtc::Candidate::Type::Relayed)
                data["path"]="TURN relay → Cloudflare SFU"; // Candidate protocol does not identify TURN transport.
            if(includeSdp && peer->gatheringState()==rtc::PeerConnection::GatheringState::Complete)
                if(auto desc=peer->localDescription()) data["sdp"]=std::string(*desc);
        }
        return data;
    }
    void close() {
        if(stopping.exchange(true))return;
        if(peer)peer->resetCallbacks();
        if(track)track->resetCallbacks();
        if(peer)peer->close();
        wake.notify_all();
        if(decoderThread.joinable())decoderThread.join();
        // Keep members alive until outstanding weak callbacks release their self reference.
    }
    ~Receiver(){close();}
};

using Handle=std::shared_ptr<Receiver>;
#define EXPORT extern "C" __declspec(dllexport)
EXPORT void* __cdecl rdv_create(HWND hwnd,const char* settings,char* error,int capacity) {
    try {
        if(!IsWindow(hwnd))throw std::runtime_error("The native video window is unavailable.");
        auto config=json::parse(settings);
        auto receiver=std::make_shared<Receiver>(hwnd,config.value("softwareOnly",false));receiver->start(config);
        return new Handle(std::move(receiver));
    } catch(const std::exception& e){copyText(e.what(),error,capacity);return nullptr;}
}
EXPORT int __cdecl rdv_offer(void* handle,const char* sdp,char* error,int capacity) {
    try {if(!handle || !sdp || strlen(sdp)>60000)throw std::runtime_error("Invalid offer.");(*static_cast<Handle*>(handle))->offer(sdp);return 0;}
    catch(const std::exception& e){copyText(e.what(),error,capacity);return -1;}
}
EXPORT int __cdecl rdv_status(void* handle,int includeSdp,char* buffer,int capacity) {
    try {auto value=(*static_cast<Handle*>(handle))->status(includeSdp!=0).dump();if(value.size()>=static_cast<size_t>(capacity))return -1;copyText(value,buffer,capacity);return 0;}
    catch(...){return -1;}
}
EXPORT void __cdecl rdv_keyframe(void* handle){try{(*static_cast<Handle*>(handle))->requestKeyframe();}catch(...) {}}
EXPORT void __cdecl rdv_bitrate(void* handle,unsigned bitrate){try{(*static_cast<Handle*>(handle))->bitrate(bitrate);}catch(...) {}}
EXPORT void __cdecl rdv_destroy(void* handle){if(!handle)return;auto p=static_cast<Handle*>(handle);(*p)->close();delete p;}
