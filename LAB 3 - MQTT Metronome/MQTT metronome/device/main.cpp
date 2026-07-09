#include <string>
#include <chrono>               // used for time measurements
#include <thread>               // used for sleep_for in main loop
#include <iostream>             // used for console output
#include <pigpiod_if2.h>        // pigpio daemon interface for GPIO on Raspberry Pi
using namespace std::chrono;
using namespace std::chrono_literals;

#include "metronome.hpp"
#include "mqtt_client.hpp"

// --- GPIO PIN DEFINITIONS ---
#define LED_RED 26      // Red LED: active during tap in "learn" mode
#define LED_GREEN 20    // Green LED: blinks on each beat in "play" mode
#define BTN_MODE 18     // Mode button: toggles "learn" mode <-> "play" mode
#define BTN_TAP 23      // Tap button: records beat timestamps in "learn" mode
#define BUZZER 4        // Buzzer: tone on tap and on beat

// --- GLOBAL BPM STATE ---
// Defined here; declared extern in mqtt_client.hpp so the MQTT callback can access them
volatile size_t current_bpm = 0;        
volatile size_t min_bpm = SIZE_MAX;     
volatile size_t max_bpm = 0;            
volatile int requested_mode = -1;       // -1 = no request pending, 0 = requested PLAY, 1 = requested LEARN; used to  communicate mode change requests from MQTT to the main loop 

// --- DEFINITION OF METRONOME ---
metronome metro;

// Helper function to update min and max BPM values and publish changes via MQTT: this is used only in main.cpp
static void update_min_max(size_t bpm, MqttClient& mqtt) {

    // Update min if new value is lower than current minimum
    if (min_bpm == SIZE_MAX || bpm < min_bpm) {
        min_bpm = bpm;
        mqtt.publish_min(min_bpm);
    }

    // Update max if new value is higher than current maximum
    if (bpm > max_bpm) {
        max_bpm = bpm;
        mqtt.publish_max(max_bpm);
    }
}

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

    // Create and start MQTT Client
    MqttClient mqtt;
    mqtt.connect();
    mqtt.loop_start();

    // Variables to track button states (for edge detection)
    bool last_mode_state = false;
    bool last_tap_state = false;

    // Timing variables for beat generation in "play" mode
    auto beat_start = steady_clock::now();
    bool beat_active = false;

    // Main loop
    while (true) {

        auto now = steady_clock::now();

        // ----------------------------------------
        // PART 1: BEAT OUTPUT (green LED + buzzer)
        // ----------------------------------------

        // Only generate beats when BPM is valid and we are NOT in learn mode
        if (current_bpm > 0 && !metro.is_timing()) {

            size_t ms_per_beat = 60000 / current_bpm;
            auto elapsed = duration_cast<milliseconds>(now - beat_start).count();

            if (!beat_active) {
                // Start a new beat when the full interval has elapsed
                if (elapsed >= static_cast<long long>(ms_per_beat)) {
                    beat_start  = now;
                    beat_active = true;

                    gpio_write(pi, LED_GREEN, 1);
                    set_PWM_frequency(pi, BUZZER, 1000);
                    set_PWM_dutycycle(pi, BUZZER, 128);

                    // Publish transient beat event (not retained)
                    mqtt.publish_beat(current_bpm);
                }
            } else {
                // End the beat pulse after 100 ms
                if (elapsed >= 100) {
                    beat_active = false;

                    gpio_write(pi, LED_GREEN, 0);
                    set_PWM_dutycycle(pi, BUZZER, 0);
                }
            }
        } else {
            // BPM not set or in learn mode: ensure outputs are off and reset timing
            if (beat_active) {
                beat_active = false;
                gpio_write(pi, LED_GREEN, 0);
                set_PWM_dutycycle(pi, BUZZER, 0);
            }
            beat_start = now;
        }

        // -------------------------------------------
        // PART 2: MODE BUTTON (Learn <-> Play toggle)
        // -------------------------------------------

        bool current_mode_state = (gpio_read(pi, BTN_MODE) == 1);

        if (current_mode_state && !last_mode_state) {

            if (metro.is_timing()) {
                // --- Leaving LEARN mode -> entering PLAY mode ---
                metro.stop_timing();
                size_t new_bpm = metro.get_bpm();

                if (new_bpm > 0) {
                    current_bpm = new_bpm;

                    // Update min/max with the new BPM from learn mode
                    update_min_max(current_bpm, mqtt);

                    mqtt.publish_bpm(current_bpm, "local");
                }
                mqtt.publish_mode(false);

            } else {
                // --- Leaving PLAY mode -> entering LEARN mode ---
                metro.start_timing();
                current_bpm = 0;
                beat_start  = steady_clock::now();

                mqtt.publish_mode(true);
                mqtt.publish_bpm(current_bpm, "local");
            }
        }

        last_mode_state = current_mode_state;

        // Remote mode change requested via MQTT:
        if (requested_mode != -1) {
            int req = requested_mode;
            requested_mode = -1;  

            // If the request is to enter LEARN mode and we're not already in it, switch to LEARN mode
            if (req == 1 && !metro.is_timing()) {
                metro.start_timing();
                current_bpm = 0;
                beat_start = steady_clock::now();

                // Publish mode change and reset BPM to dashboard
                mqtt.publish_mode(true);
                mqtt.publish_bpm(current_bpm, "local");

            } 
            // If the request is to enter PLAY mode and we're currently in LEARN mode, switch to PLAY mode
            else if (req == 0 && metro.is_timing()) {
                metro.stop_timing();
                size_t new_bpm = metro.get_bpm();
                if (new_bpm > 0) {
                    current_bpm = new_bpm;
                    update_min_max(current_bpm, mqtt);

                    // Publish new BPM and mode change to dashboard
                    mqtt.publish_bpm(current_bpm, "local");
                }

                // Publish mode change to dashboard
                mqtt.publish_mode(false);
            }
        }

        // -------------------------------------
        // PART 3: TAP BUTTON (Learn mode only)
        // -------------------------------------

        bool current_tap_state = (gpio_read(pi, BTN_TAP) == 1);

        if (metro.is_timing()) {
            if (current_tap_state && !last_tap_state) {
                // Rising edge: record tap + give feedback
                metro.tap();

                gpio_write(pi, LED_RED, 1);
                set_PWM_frequency(pi, BUZZER, 1500);
                set_PWM_dutycycle(pi, BUZZER, 128);

            } else if (!current_tap_state && last_tap_state) {
                // Falling edge: turn off feedback
                gpio_write(pi, LED_RED, 0);
                set_PWM_dutycycle(pi, BUZZER, 0);
            }
        } else {
            // Not in learn mode: keep red LED off
            gpio_write(pi, LED_RED, 0);
        }

        last_tap_state = current_tap_state;
    }

    // Cleanup (unreachable in normal use, here for completeness)
    mqtt.loop_stop();
    mqtt.disconnect();
    pigpio_stop(pi);
    return 0;
}
