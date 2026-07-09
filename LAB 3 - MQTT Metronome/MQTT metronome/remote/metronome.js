// Global variables
let client = null;      // MQTT client instance
let ipAddress = "";     // Last used IP address for connection
let currentMode = null; //last known mode: "learning" | "playing" | null

// Pressing 'Enter' inside the IP field triggers connection
document.getElementById("ip-address").addEventListener("keypress", function (event) {
    if (event.key === "Enter") {
        event.preventDefault();
        updateConnection();
    }
});

// Function to connect to the MQTT broker using the provided IP address
function updateConnection() {

    // Get the IP address from the input field
    ipAddress = document.getElementById('ip-address').value.trim();
    if (ipAddress === "") 
        return;

    // If a client already exists, disconnect it first
    if (client !== null) {
        try { 
            client.disconnect(); 
        } catch (e) {
            console.warn("Client wasn't connected:", e);
        }
    }

    // Create a new Paho client instance
    const clientId = "web_client_" + parseInt(Math.random() * 100, 10);
    client = new Paho.Client(ipAddress, 9001, clientId);

    // Set callback handlers: connection lost and message arrived
    client.onConnectionLost = onConnectionLost;
    client.onMessageArrived = onMessageArrived;

    // Connect the client, with success and failure callbacks
    client.connect({
        onSuccess: onConnect,
        onFailure: onFailure
    });
}

// Function called when the client successfully connects to the broker
function onConnect() {
    console.log("[MQTT] Connected to broker");

    // Update connection status badge
    const statusBadge = document.getElementById('connection-status');
    statusBadge.innerText = "Connected";
    statusBadge.className = "badge online";

    // Subscribe to all state topics, event topics, and the device status topic
    client.subscribe("metronome/iotalianos/state/#");
    client.subscribe("metronome/iotalianos/event/#");
    client.subscribe("metronome/iotalianos/status");
}

// Function called when the client fails to connect to the broker
function onFailure(responseObject) {
    console.error("[MQTT] Connection failed:", responseObject.errorMessage);
    handleDisconnection();
}

// Function called when the connection to the broker is lost
function onConnectionLost(responseObject) {
    if (responseObject.errorCode !== 0) {
        console.warn("[MQTT] Connection lost:", responseObject.errorMessage);
    }
    handleDisconnection();
}

// Function to handle disconnection: updates the UI to reflect offline status and resets displayed values
function handleDisconnection() {

    // Update connection status badge
    const statusBadge = document.getElementById('connection-status');
    statusBadge.innerText = "Disconnected";
    statusBadge.className = "badge offline";

    // Reset displayed values to defaults
    currentMode = null;
    document.getElementById('current-bpm').innerText = "--";
    document.getElementById('min-bpm').innerText = "--";
    document.getElementById('max-bpm').innerText  = "--";
    document.getElementById('current-mode').innerText = "--";

    // Re-enable controls in case they were disabled (e.g. if we were in learn mode before disconnecting)
    setBpmControlsEnabled(true); 
}

// Function that handles all incoming MQTT messages and updates the UI.
function onMessageArrived(message) {
    try {
        // Parse the JSON payload and get the topic
        const payload = JSON.parse(message.payloadString);
        const topic = message.destinationName;
        console.log("[MQTT] Message:", topic, payload);

        // --- Device status (online / offline) ---
        if (topic === "metronome/iotalianos/status") {
            // If offline, we treat it as a disconnection and update the UI accordingly
            if (payload.status === "offline") {
                handleDisconnection();
            } 
            // If online, we update the status badge (we don't reset values here, as they will be updated by their respective retained messages)
            else if (payload.status === "online") {
                const statusBadge = document.getElementById('connection-status');
                statusBadge.innerText = "Connected";
                statusBadge.className = "badge online";
            }
        }

        // --- Current BPM ---
        // Payload: ex. { "bpm": 96, "source": "local"|"remote" }
        else if (topic === "metronome/iotalianos/state/bpm") {
            document.getElementById('current-bpm').innerText =
                (payload.bpm !== undefined && payload.bpm !== null) ? payload.bpm : "--";
        }

        // --- Minimum BPM ---
        // Payload: ex. { "value": 72 } or { "value": null } on reset
        else if (topic === "metronome/iotalianos/state/min") {
            document.getElementById('min-bpm').innerText =
                (payload.value !== undefined && payload.value !== null) ? payload.value : "--";
        }

        // --- Maximum BPM ---
        // Payload: ex. { "value": 120 } or { "value": null } on reset
        else if (topic === "metronome/iotalianos/state/max") {
            document.getElementById('max-bpm').innerText =
                (payload.value !== undefined && payload.value !== null) ? payload.value : "--";
        }

        // --- Mode (learning / playing) ---
        // Payload: ex. { "mode": "learning" } or { "mode": "playing" }
        else if (topic === "metronome/iotalianos/state/mode") {
            if (payload.mode !== undefined && payload.mode !== null) {
                currentMode = payload.mode;
                const modeEl = document.getElementById('current-mode');

                // Capitalize the first letter for display
                modeEl.innerText = payload.mode.charAt(0).toUpperCase() + payload.mode.slice(1);

                // Color the mode text: orange for learning, blue for playing
                modeEl.style.color = payload.mode === "learning" ? "#e67e22" : "#3498db";

                // Disable remote BPM setting while in learn mode
                setBpmControlsEnabled(payload.mode !== "learning");
            }
        }

        // --- Beat event (transient, not retained) ---
        // Payload: ex. { "timestamp": "...", "bpm": 96 }
        else if (topic === "metronome/iotalianos/event/beat") {
            console.log("[MQTT] Beat event at", payload.timestamp, "- BPM:", payload.bpm);
        }

    } catch (e) {
        console.error("[MQTT] Error parsing payload:", e, message.payloadString);
    }
}

// Function to enable or disable the BPM input and button based on the current mode
function setBpmControlsEnabled(enabled) {
    const input = document.getElementById('new-bpm');
    const btn = document.getElementById('btn-set-bpm');
    input.disabled = !enabled;
    btn.disabled = !enabled;
    btn.style.opacity = enabled ? "1" : "0.4";
    input.style.opacity = enabled ? "1" : "0.4";
    input.style.cursor = enabled ? "" : "not-allowed";
    btn.style.cursor = enabled ? "pointer" : "not-allowed";
}

// Function to send a set_bpm command to the broker with the value entered in the input field
function setBPM() {

    // Validate connection
    if (!client || !client.isConnected()) {
        console.warn("[MQTT] Cannot set BPM: not connected.");
        return;
    }

    // Get the new BPM value from the input field
    const newBpm = parseInt(document.getElementById('new-bpm').value);

    // Validate the BPM value
    if (isNaN(newBpm) || newBpm <= 0) 
        return;

    // Send the set_bpm command to the broker
    const message = new Paho.Message(JSON.stringify({ bpm: newBpm }));
    message.destinationName = "metronome/iotalianos/cmd/set_bpm";

    // Use QoS 1 to ensure the message is delivered at least once
    message.qos = 1;
    client.send(message);

    // Clear the input field
    document.getElementById('new-bpm').value = '';
}

// Function to toggle between learning and playing modes
function switchMode() {

    // Validate connection
    if (!client || !client.isConnected()) {
        console.warn("[MQTT] Cannot switch mode: not connected.");
        return;
    }

    // Toggle mode: if currently in learning, switch to play; if currently in play, switch to learn; if unknown, default to learn
    const targetMode = (currentMode === "learning") ? "play" : "learn";
    setMode(targetMode);
}

// Function to send a set_mode command to the broker with the specified mode ("learn" or "play")
function setMode(mode) {

    // Validate connection
    if (!client || !client.isConnected()) {
        console.warn("[MQTT] Cannot set mode: not connected.");
        return;
    }

    // Send the set_mode command to the broker
    const message = new Paho.Message(JSON.stringify({ mode: mode }));
    message.destinationName = "metronome/iotalianos/cmd/set_mode";

    // Use QoS 1 to ensure the message is delivered at least once
    message.qos = 1;
    client.send(message);
}

// Function to send a reset_min command to the broker, which will reset the minimum BPM value
function deleteMin() {

    // Validate connection
    if (!client || !client.isConnected()) {
        console.warn("[MQTT] Cannot reset min: not connected.");
        return;
    }

    // Send the reset_min command to the broker
    const message = new Paho.Message(JSON.stringify({ reset: true }));
    message.destinationName = "metronome/iotalianos/cmd/reset_min";

    // Use QoS 1 to ensure the message is delivered at least once
    message.qos = 1;
    client.send(message);
}

// Function to send a reset_max command to the broker, which will reset the maximum BPM value
function deleteMax() {

    // Validate connection
    if (!client || !client.isConnected()) {
        console.warn("[MQTT] Cannot reset max: not connected.");
        return;
    }

    // Send the reset_max command to the broker
    const message = new Paho.Message(JSON.stringify({ reset: true }));
    message.destinationName = "metronome/iotalianos/cmd/reset_max";

    // Use QoS 1 to ensure the message is delivered at least once
    message.qos = 1;
    client.send(message);
}
