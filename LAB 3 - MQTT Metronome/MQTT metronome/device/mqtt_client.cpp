#include "mqtt_client.hpp"
#include <cstring>
#include <ctime>
#include <chrono>
#include <iostream>
#include <string>

// --- MQTT CLIENT IMPLEMENTATION ---

// Constructor: initializes Mosquitto client and sets up callbacks
MqttClient::MqttClient() {

    // Initialize the Mosquitto library and create a new client instance
    mosquitto_lib_init();
    
    // Initialize a clean instance
    mosq = mosquitto_new("metronome_client", true, this);
    
    if (mosq) {
        
        // Set up callbacks for connection and incoming messages
        mosquitto_connect_callback_set(mosq, MqttClient::on_connect_callback);
        mosquitto_message_callback_set(mosq, MqttClient::on_message_callback);
        
        // Set Last Will and Testament (LWT) to notify if the client disconnects unexpectedly
        const char* lwt_topic = "metronome/iotalianos/status";

        // Payload to publish if the client disconnects unexpectedly: sets status to "offline"
        const char* lwt_payload = "{\"status\": \"offline\"}";

        // Ensure the message is delivered at least once, even if the client disconnects before it can be sent
        int qos = 1;

        // Broker will keep the last "offline" status and send it to any new subscribers immediately.
        bool retain = true;
        
        // Set the Last Will and Testament (LWT) message to be published if the client disconnects unexpectedly
        mosquitto_will_set(mosq, lwt_topic, strlen(lwt_payload), lwt_payload, qos, retain);
    }
}

// Clean up Mosquitto resources on destruction
MqttClient::~MqttClient() {
    if (mosq) {
        mosquitto_destroy(mosq);
    }
    mosquitto_lib_cleanup();
}

// Connect to the MQTT broker
void MqttClient::connect() {
    if (mosq) {
        int keepalive = 60;
        mosquitto_connect(mosq, "localhost", 1883, keepalive);
    }
}

// Disconnect from the MQTT broker
void MqttClient::disconnect() {
    if (mosq) {
        mosquitto_disconnect(mosq);
    }
}

// Start the network loop 
void MqttClient::loop_start() {
    if (mosq) {
        mosquitto_loop_start(mosq);
    }
}

// Stop the network loop 
void MqttClient::loop_stop() {
    if (mosq) {
        mosquitto_loop_stop(mosq, true);
    }
}

// Called when the client successfully connects to the broker: publishes "online" status and subscribes to commands topic.
void MqttClient::on_connect_callback(struct mosquitto *mosq, void *userdata, int result) {

    // IF connection is successful
    if (result == 0) {
        const char* pub_topic = "metronome/iotalianos/status";
        const char* pub_payload = "{\"status\": \"online\"}";
        
        // Publish the "online" status message to the broker with QoS 1 and retain it so new subscribers get the last known status immediately
        mosquitto_publish(mosq, NULL, pub_topic, strlen(pub_payload), pub_payload, 1, true);
        mosquitto_subscribe(mosq, NULL, "metronome/iotalianos/cmd/#", 1);
        
        printf("[MQTT] Connected to broker.\n");
    } else {
        printf("[MQTT] Failed to connect to broker. Error code: %d\n", result);
    }
}

// Called when a message is received on a subscribed topic: processes commands to set BPM, change mode or reset min/max.
void MqttClient::on_message_callback(struct mosquitto *mosq, void *userdata, const struct mosquitto_message *message) {

    // Ignore empty messages
    if (!message->payloadlen) 
        return;

    // Convert topic and payload to strings for easier processing
    std::string topic(message->topic);
    std::string payload(static_cast<char*>(message->payload), message->payloadlen);

    // We only handle messages on topics starting with "metronome/iotalianos/cmd/"
    if (topic.find("metronome/iotalianos/cmd/") == std::string::npos) 
        return;

    // --- set_bpm ---
    if (topic.find("set_bpm") != std::string::npos) {

        // Parse the first number found in the payload (e.g. {"bpm": 120})
        size_t start_pos = payload.find_first_of("0123456789");
        if (start_pos == std::string::npos) 
            return;

        // Extract the BPM value as a substring and convert it to an unsigned long integer
        size_t end_pos = payload.find_first_not_of("0123456789", start_pos);
        if (end_pos == std::string::npos)
            end_pos = payload.length();

        // Extract the BPM substring from the payload
        std::string bpm_str = payload.substr(start_pos, end_pos - start_pos);

        try {

            // Convert the BPM string to a size_t value
            size_t parsed_bpm = std::stoul(bpm_str);

            // Update global current BPM
            current_bpm = parsed_bpm;
            printf("[MQTT] set_bpm: %zu\n", current_bpm);

            // Publish new current BPM to dashboard, tagging source as "remote"
            std::string bpm_payload = "{\"bpm\": " + std::to_string(current_bpm) + ", \"source\": \"remote\"}";
            mosquitto_publish(mosq, NULL, "metronome/iotalianos/state/bpm", bpm_payload.length(), bpm_payload.c_str(), 1, true);

            // Update min if new value is lower than current minimum
            if (parsed_bpm < min_bpm) {
                min_bpm = parsed_bpm;
                printf("[MQTT] New min_bpm: %zu\n", min_bpm);

                // Publish new minimum BPM to dashboard
                std::string min_payload = "{\"value\": " + std::to_string(min_bpm) + "}";
                mosquitto_publish(mosq, NULL, "metronome/iotalianos/state/min",min_payload.length(), min_payload.c_str(), 1, true);
            }

            // Update max if new value is higher than current maximum
            if (parsed_bpm > max_bpm) {
                max_bpm = parsed_bpm;
                printf("[MQTT] New max_bpm: %zu\n", max_bpm);

                // Publish new maximum BPM to dashboard
                std::string max_payload = "{\"value\": " + std::to_string(max_bpm) + "}";
                mosquitto_publish(mosq, NULL, "metronome/iotalianos/state/max", max_payload.length(), max_payload.c_str(), 1, true);
            }

        } catch (...) {
            printf("[MQTT] Error parsing BPM from payload: %s\n", bpm_str.c_str());
        }
    }

    // --- set_mode ---
    else if (topic.find("set_mode") != std::string::npos) {
        
        // If payload contains "learn", request to switch to learn mode
        if (payload.find("\"learn\"") != std::string::npos) {
            requested_mode = 1; 
            printf("[MQTT] set_mode: learn\n");
        } 
        // If payload contains "play", request to switch to play mode
        else if (payload.find("\"play\"") != std::string::npos) {
            requested_mode = 0;
            printf("[MQTT] set_mode: play\n");
        }
    }

    // --- CMD: reset_min ---
    else if (topic.find("reset_min") != std::string::npos) {
        
        min_bpm = SIZE_MAX;  
        printf("[MQTT] reset_min\n");

        // Publish null, so the dashboard shows "--"
        const char* pub_payload = "{\"value\": null}";
        mosquitto_publish(mosq, NULL, "metronome/iotalianos/state/min", strlen(pub_payload), pub_payload, 1, true);
    }

    // --- CMD: reset_max ---
    else if (topic.find("reset_max") != std::string::npos) {
        
        max_bpm = 0; 
        printf("[MQTT] reset_max\n");

        // Publish null so the dashboard shows "--"
        const char* pub_payload = "{\"value\": null}";
        mosquitto_publish(mosq, NULL, "metronome/iotalianos/state/max", strlen(pub_payload), pub_payload, 1, true);
    }
}

// Publish function for BPM changes
void MqttClient::publish_bpm(size_t bpm, const std::string& source) {
    
    if (!mosq) 
        return;

    // Publish BPM with source information
    std::string payload = "{\"bpm\": " + std::to_string(bpm) + ", \"source\": \"" + source + "\"}";
    mosquitto_publish(mosq, NULL, "metronome/iotalianos/state/bpm", payload.length(), payload.c_str(), 1, true);
}

// Publish function for minimum BPM changes
void MqttClient::publish_min(size_t min) {
    
    if (!mosq) 
        return;

    // Publish new minimum BPM value
    std::string payload = "{\"value\": " + std::to_string(min) + "}";
    mosquitto_publish(mosq, NULL, "metronome/iotalianos/state/min", payload.length(), payload.c_str(), 1, true);
}

// Publish function for maximum BPM changes
void MqttClient::publish_max(size_t max) {
    
    if (!mosq) 
        return;
    
    // Publish new maximum BPM value
    std::string payload = "{\"value\": " + std::to_string(max) + "}";
    mosquitto_publish(mosq, NULL, "metronome/iotalianos/state/max", payload.length(), payload.c_str(), 1, true);
}

void MqttClient::publish_mode(bool is_learning) {
    
    if (!mosq) 
        return;

    // Publish new mode status
    std::string mode_str = is_learning ? "learning" : "playing";
    std::string payload  = "{\"mode\": \"" + mode_str + "\"}";
    mosquitto_publish(mosq, NULL, "metronome/iotalianos/state/mode", payload.length(), payload.c_str(), 1, true);
}

// Publish function for beat events, includes timestamp and BPM, not retained (transient)
void MqttClient::publish_beat(size_t bpm) {
    if (!mosq) 
        return;

    // Build  timestamp from system clock
    auto now = std::chrono::system_clock::now();
    std::time_t now_t = std::chrono::system_clock::to_time_t(now);
    char ts_buf[32];
    std::strftime(ts_buf, sizeof(ts_buf), "%Y-%m-%dT%H:%M:%SZ", std::gmtime(&now_t));

    // Publish beat event with timestamp and BPM information
    std::string payload = "{\"timestamp\": \"" + std::string(ts_buf) + "\", \"bpm\": " + std::to_string(bpm) + "}";
    mosquitto_publish(mosq, NULL, "metronome/iotalianos/event/beat", payload.length(), payload.c_str(), 1, false);  // -> retain = false: beat events are transient, not long-lived state
}
