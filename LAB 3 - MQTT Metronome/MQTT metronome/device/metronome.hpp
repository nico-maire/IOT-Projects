#pragma once

#include <cstddef>		// used for size_t

// --- DEFINITION OF METRONOME CLASS ---
class metronome {
public:
	
	// Number of beat samples to keep for BPM calculation
	enum { beat_samples = 3 };

public:
	
	// Constructor: initializes timing state and beat counter
	metronome()	: m_timing(false), m_beat_count(0) {}
	
	// Default destructor
	~metronome() {}

public:
	
	// Enable "learn" mode: tap() will start recording tap intervals
	void start_timing();
	
	// Disable "learn" mode: tap() will ignore the input
	void stop_timing();

	// Record a tap: if in "learn" mode, calculate the interval since the last tap and store it
	// The timestamp is inserted at the next available position in m_beats. If the buffer is full, the oldest value is discarded.
	void tap();

	// Returns true if the metronome is currently in timing mode
	bool is_timing() const { 
		return m_timing; 
	}

	// Computes the BPM from the differences between consecutive stored beats.
	// returns 0 if there are not enough samples.
	size_t get_bpm() const;

private:

	// Indicates whether the metronome is currently in "learn" mode (true) or "play" mode (false) 
	bool m_timing;

	// Buffer storing the last beat timestamps: new samples are appended at the end, oldest removed when full
	size_t m_beats[beat_samples];

	// Number of valid beat samples currently stored
	size_t m_beat_count;
};

