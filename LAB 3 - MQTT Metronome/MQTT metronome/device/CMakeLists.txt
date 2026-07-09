cmake_minimum_required(VERSION 3.10)
project(main)

set(CMAKE_CXX_STANDARD 14)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

add_executable(main main.cpp metronome.cpp mqtt_client.cpp)

target_link_libraries(main PRIVATE mosquitto pigpiod_if2 boost_system crypto ssl)
