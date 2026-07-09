#include "metronome.hpp"
#include <chrono>           // used for time measurements

// Stores the timestamp of the previous tap using a steady monotonic clock.
// steady_clock is not affected by system time changes, making it ideal for measuring time intervals between taps.
static std::chrono::time_point<std::chrono::steady_clock> last_tap_time;

// Indicates whether the next tap is the first one
static bool first_tap = true;

// --- IMPLEMENTATION OF METRONOME FUNCTIONS ---

// Start "learn" mode
void metronome::start_timing() {

    // Enable "learn" mode
    m_timing = true;

    // Reset stored beat intervals count
    m_beat_count = 0;

    // The next tap will be the first one: reset to ensure correct interval calculation
    first_tap = true;

    // Clear previously stored intervals
    for (int i = 0; i < beat_samples; ++i) {
        m_beats[i] = 0;
    }
}

// Stop "learn" mode
void metronome::stop_timing() {

    // Disable "learn" mode
    m_timing = false;
}

// Record a tap: if in "learn" mode, calculate the interval since the last tap and store it
void metronome::tap() {

    // If not in "learn" mode, ignore the tap
    if (!m_timing) 
        return; 

    //  Clear previously stored intervals
    auto now = std::chrono::steady_clock::now();

    // If this is the first tap, just store the time reference and do not compute any interval yet
    if (first_tap) {
        first_tap = false;
        last_tap_time = now;
        return;
    }

    // Otherwise, compute the time difference (in milliseconds) from the previous tap
    auto delta = std::chrono::duration_cast<std::chrono::milliseconds>(now - last_tap_time).count();
    
    // Update the last tap timestamp
    last_tap_time = now;

    // Store the interval in the circular buffer: insert at the next position, overwriting the oldest if full
    // The index is computed with modulo (%) so that when it reaches beat_samples, it wraps back to 0 and starts overwriting the oldest stored interval.
    m_beats[m_beat_count % beat_samples] = delta;
    m_beat_count++;
}

// Compute BPM from the stored intervals
size_t metronome::get_bpm() const {
    
    // If there are not enough samples (e.g. 3 intervals require 4 taps) to calculate a reliable BPM, return 0
    if (m_beat_count < beat_samples) 
        return 0;

    // Sum the stored intervals to calculate the average time between taps
    size_t sum = 0;
    for (int i = 0; i < beat_samples; ++i) {
        sum += m_beats[i];
    }
    
    // Compute the average interval in milliseconds
    size_t avg_ms = sum / beat_samples;
    if (avg_ms == 0) 
        return 0;

    // Convert milliseconds to (BPM)
    return 60000 / avg_ms;
}
