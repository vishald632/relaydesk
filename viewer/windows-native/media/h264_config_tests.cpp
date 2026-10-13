#include "h264_config.hpp"
#include <algorithm>
#include <stdexcept>
#include <iostream>

static void require(bool okay) { if(!okay)throw std::runtime_error("H.264 parameter-set regression"); }
static std::vector<std::byte> bytes(std::initializer_list<unsigned char> input) {
    std::vector<std::byte> result;for(auto value:input)result.push_back(std::byte{value});return result;
}
int main() {
    H264Configuration config;
    auto sps=bytes({0,0,0,1,0x67,0x42,0x80});
    auto pps=bytes({0,0,1,0x68,0x11});
    require(!config.inspect(sps).slice);
    require(!config.inspect(pps).slice);
    auto idr=bytes({0,0,1,0x65,0x12});auto original=idr;
    auto info=config.inspect(idr);require(info.idr && info.slice);
    config.prependMissing(idr,info);
    auto expected=sps;expected.insert(expected.end(),pps.begin(),pps.end());expected.insert(expected.end(),original.begin(),original.end());
    require(idr==expected);
    // Inline parameters must not be duplicated, including after a decoder reset.
    info=config.inspect(idr);config.prependMissing(idr,info);require(idr==expected);
    auto delta=bytes({0,0,1,0x41,0x11});auto before=delta;
    config.prependMissing(delta,config.inspect(delta));require(delta==before);
    require(!config.inspect(bytes({0,0,0,1})).slice);
    auto nextSps=bytes({0,0,1,0x67,0x64,0x80});config.inspect(nextSps);
    idr=original;config.prependMissing(idr,config.inspect(idr));
    require(std::equal(nextSps.begin(),nextSps.end(),idr.begin()));
    std::cout<<"H.264 split-parameter, IDR recovery and malformed-prefix tests passed.\n";
}
