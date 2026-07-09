#pragma once

#include <mosquitto.h>
#include <string>

// Declaration of global variables (defined in main.cpp)
extern volatile size_t current_bpm;
extern volatile size_t min_bpm;
extern volatile size_t max_bpm;
extern volatile int requested_mode; // -1 = no request pending, 0 = requested PLAY, 1 = requested LEARN

// --- DEFINITION OF MQTT CLIENT CLASS ---
class MqttClient {

private:

    // Mosquitto client instance
    struct mosquitto *mosq;

    // MQTT topic for publishing status updates
    const char* status_topic = "metronome/iotalianos/status";

    // Callback triggered when the client connects to the broker
    static void on_connect_callback(struct mosquitto *mosq, void *userdata, int result);

    // Callback triggered when a message is received on a subscribed topic
    static void on_message_callback(struct mosquitto *mosq, void *userdata, const struct mosquitto_message *message);

public:
    
    // Constructor
    MqttClient();

    // Destructor
    ~MqttClient();

    // Connection management
    void connect();
    void disconnect();
    void loop_start();
    void loop_stop();

    // Publishing functions for BPM, min/max, mode and beat events
    void publish_bpm(size_t bpm, const std::string& source = "local");
    void publish_min(size_t min);
    void publish_max(size_t max);
    void publish_mode(bool is_learning);
    void publish_beat(size_t bpm);
};
