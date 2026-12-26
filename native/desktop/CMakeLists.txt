cmake_minimum_required(VERSION 3.20)
project(FeimoDesktop LANGUAGES CXX)
find_program(NODE_EXECUTABLE node REQUIRED)
set(ATLAS "${CMAKE_CURRENT_BINARY_DIR}/tiles.generated.hpp")
add_custom_command(OUTPUT "${ATLAS}"
  COMMAND "${NODE_EXECUTABLE}" "${CMAKE_CURRENT_SOURCE_DIR}/tiles.cjs" "${ATLAS}"
  DEPENDS tiles.cjs codex-icon.png ../../renderer/workbar/tabs/desktop-glyphs.js
          ../../assets/icons/feimo-orb-strip.png ../../assets/icons/feimo-orb.png
          ../../assets/icons/feimo-orb-music-strip.png VERBATIM)
add_library(FeimoDesktop SHARED dock.cpp "${ATLAS}")
add_executable(DockRenderTest EXCLUDE_FROM_ALL render-test.cpp "${ATLAS}")
add_executable(DockWeChatTest EXCLUDE_FROM_ALL wechat-test.cpp)
foreach(target FeimoDesktop DockRenderTest DockWeChatTest)
  target_include_directories(${target} PRIVATE "${CMAKE_CURRENT_BINARY_DIR}")
  target_compile_features(${target} PRIVATE cxx_std_17)
  target_compile_definitions(${target} PRIVATE UNICODE _UNICODE NOMINMAX WIN32_LEAN_AND_MEAN _WIN32_WINNT=0x0A00)
  set_property(TARGET ${target} PROPERTY MSVC_RUNTIME_LIBRARY "MultiThreaded")
  target_compile_options(${target} PRIVATE /utf-8 /W4 /EHsc)
  target_link_libraries(${target} PRIVATE user32 gdi32 gdiplus shell32 shlwapi ole32 oleaut32 uuid dwmapi shcore)
endforeach()
