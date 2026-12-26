cmake_minimum_required(VERSION 3.20)
project(FeimoDevices LANGUAGES CXX)
add_executable(FeimoDevices WIN32 devices.cpp)
target_compile_features(FeimoDevices PRIVATE cxx_std_20)
target_compile_definitions(FeimoDevices PRIVATE WINRT_NO_SOURCE_LOCATION UNICODE _UNICODE NOMINMAX WIN32_LEAN_AND_MEAN _WIN32_WINNT=0x0A00)
set_property(TARGET FeimoDevices PROPERTY MSVC_RUNTIME_LIBRARY "MultiThreaded")
target_compile_options(FeimoDevices PRIVATE /utf-8 /W4 /EHsc)
target_link_libraries(FeimoDevices PRIVATE windowsapp user32 ole32 oleaut32 wbemuuid dxva2 wlanapi bcrypt shell32 propsys
    gdi32 windowscodecs crypt32)

add_executable(DisplayReplyTest EXCLUDE_FROM_ALL display-test.cpp)
target_compile_features(DisplayReplyTest PRIVATE cxx_std_20)
target_compile_definitions(DisplayReplyTest PRIVATE UNICODE _UNICODE NOMINMAX WIN32_LEAN_AND_MEAN _WIN32_WINNT=0x0A00)
target_compile_options(DisplayReplyTest PRIVATE /utf-8 /W4 /EHsc)
target_link_libraries(DisplayReplyTest PRIVATE windowsapp user32 ole32 oleaut32 wbemuuid dxva2)

# Standalone, silent WASAPI fixture for mixer-test.cjs. Not distributed.
add_executable(FeimoMixerTest EXCLUDE_FROM_ALL mixer-test.cpp)
target_compile_features(FeimoMixerTest PRIVATE cxx_std_20)
target_compile_definitions(FeimoMixerTest PRIVATE UNICODE _UNICODE NOMINMAX WIN32_LEAN_AND_MEAN _WIN32_WINNT=0x0A00)
target_compile_options(FeimoMixerTest PRIVATE /utf-8 /W4 /EHsc)
target_link_libraries(FeimoMixerTest PRIVATE windowsapp ole32 user32 bcrypt)
