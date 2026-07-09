#include <string>
#include <chrono>               // used for time measurements
#include <thread>               // used for sleep_for in main loop
#include <iostream>             // used for console output
#include <pigpiod_if2.h>        // pigpio daemon interface for GPIO on Raspberry Pi
using namespace std::chrono;
using namespace std::chrono_literals;

#include "metronome.hpp"
#include "rest.hpp"  

// --- GPIO PIN DEFINITIONS ---
#define LED_RED 26      // Red LED: active during tap in "learn" mode
#define LED_GREEN 20    // Green LED: blinks on each beat in "play" mode
#define BTN_MODE 18     // Mode button: toggles "learn" mode <-> "play" mode
#define BTN_TAP 23      // Tap button: records beat timestamps in "learn" mode
#define BUZZER 4        // Buzzer: tone on tap and on beat

// --- REST API CONFIGURATION ---
#define REST_PORT "http://0.0.0.0:8080"

// --- GLOBAL BPM STATE --- 
// Defined here, declared extern in rest.hpp, so rest.cpp can access them
volatile size_t current_bpm = 0;
volatile size_t min_bpm = 0;
volatile size_t max_bpm = 0;

// --- DEFINITION OF METRONOME ---
metronome metro;

// --- MAIN ---
int main() {

    // GPIO initialization
    int pi = pigpio_start(NULL, NULL);
    if (pi < 0) {
        printf("Error: pigpio initialization failed; run 'sudo pigpiod'\n");
        return 1;
    }

    // Set GPIO modes: LEDs and buzzer as outputs, buttons as inputs
    set_mode(pi, LED_RED, PI_OUTPUT);
    set_mode(pi, LED_GREEN, PI_OUTPUT);
    set_mode(pi, BUZZER, PI_OUTPUT);
    set_mode(pi, BTN_MODE, PI_INPUT);
    set_mode(pi, BTN_TAP, PI_INPUT);

    // At startup, ensure all outputs are off
    gpio_write(pi, LED_RED, 0);
    gpio_write(pi, LED_GREEN, 0);
    set_PWM_dutycycle(pi, BUZZER, 0);

    // Create and start REST HTTP listener
    auto listener = rest::make_endpoint(REST_PORT);
    listener.open().wait();

    // Variables to track button states and beat timing
    bool last_mode_state = false;
    bool last_tap_state  = false;

    // Timing variables for beat generation in "play" mode
    auto beat_start  = steady_clock::now();
    bool beat_active = false;   

    // Main loop
    while (true) {

        // Get the current time 
        auto now = steady_clock::now();

        // ----------------------------------------
        // PART 1: BEAT OUTPUT (green LED + buzzer)
        // ----------------------------------------
        
        // If we have a valid BPM and we are not in learn mode
        if (current_bpm > 0 && !metro.is_timing()) {

            // Calculate the duration of each beat in milliseconds based on the current BPM and check how much time has elapsed since the last beat started
            size_t ms_per_beat = 60000 / current_bpm;
            auto elapsed = duration_cast<milliseconds>(now - beat_start).count();

            // If we're not currently in an active beat
            if (!beat_active) {

                // If the elapsed time since the last beat started exceeds the duration of a beat
                if (elapsed >= static_cast<long long>(ms_per_beat)) {

                    // Start a new beat: record the current time as the new beat start and set the beat_active flag to true
                    beat_start = now;
                    beat_active = true;

                    // Turn on the green LED and the buzzer with a tone (e.g. 1000 Hz)
                    gpio_write(pi, LED_GREEN, 1);
                    set_PWM_frequency(pi, BUZZER, 1000);
                    set_PWM_dutycycle(pi, BUZZER, 128);
                }
            } 
            // Otherwise, if we're currently in an active beat
            else {

                // If the elapsed time since the beat started exceeds the duration of a beat (e.g. 100 ms)
                if (elapsed >= 100) {

                    // Set the beat_active flag to false to turn off the beat outputs
                    beat_active = false;

                    // Turn off the green LED and buzzer
                    gpio_write(pi, LED_GREEN, 0);
                    set_PWM_dutycycle(pi, BUZZER, 0);
                }
            }
        } 
        // If BPM is not set or we're in "learn" mode
        else {

            // If we were previously in an active beat
            if (beat_active) {

                // Set the beat_active flag to false
                beat_active = false;

                // Turn off the green LED and buzzer
                gpio_write(pi, LED_GREEN, 0);
                set_PWM_dutycycle(pi, BUZZER, 0);
            }

            // Set the beat_start time to now
            beat_start = now;
        }

        // -------------------------------------------
        // PART 2: MODE BUTTON (Learn <-> Play toggle)
        // -------------------------------------------

        // Read the current state of the mode button (active high) and compare it to the last known state to detect rising edges (button presses)
        bool current_mode_state = (gpio_read(pi, BTN_MODE) == 1);
        
        // If we detect a rising edge on the mode button, toggle between "learn" and "play" mode
        if (current_mode_state && !last_mode_state) {

            // If we are currently in "learn" mode
            if (metro.is_timing()) {

                // Stop timing and calculate the new BPM based on the recorded taps
                metro.stop_timing();
                size_t new_bpm = metro.get_bpm();
                
                // If a valid BPM was calculated, update the global BPM state and the min/max values
                if (new_bpm > 0) {
                    current_bpm = new_bpm;
                    update_min_max(current_bpm);
                }
            } 
            // Otherwise, if we are currently in "play" mode
            else {
                
                // Start timing, reset the BPM to 0 and record the current time as the start of the first beat interval
                metro.start_timing();
                current_bpm = 0;
                beat_start  = steady_clock::now();
            }
        }

        // Update the last known mode state for the next iteration
        last_mode_state = current_mode_state;

        // -------------------------------------
        // PART 3 - TAP BUTTON (Learn mode only)
        // -------------------------------------

        // Read the current state of the tap button (active high) and compare it to the last known state to detect rising edges (taps)
        bool current_tap_state = (gpio_read(pi, BTN_TAP) == 1);

        // If we are currently in "learn" mode
        if (metro.is_timing()) {

            // If we detect a rising edge on the tap button
            if (current_tap_state && !last_tap_state) {

                // Record the tap
                metro.tap();

                // Turn on the red LED and the buzzer for feedback on the tap
                gpio_write(pi, LED_RED, 1);
                set_PWM_frequency(pi, BUZZER, 1500);
                set_PWM_dutycycle(pi, BUZZER, 128);
            } 
            // Otherwise, turn off the red LED and buzzer when the tap button is released
            else if (!current_tap_state && last_tap_state) {
                gpio_write(pi, LED_RED, 0);
                set_PWM_dutycycle(pi, BUZZER, 0);
            }
        } 
        // If we're not in "learn" mode, turn off the red LED and ignore tap inputs
        else {
            gpio_write(pi, LED_RED, 0);
        }

        // Update the last known tap state for the next iteration
        last_tap_state = current_tap_state;
    }

    // Cleanup
    listener.close().wait();
    pigpio_stop(pi);
    return 0;
}
