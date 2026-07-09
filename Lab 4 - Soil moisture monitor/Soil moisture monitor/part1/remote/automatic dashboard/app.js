// Definition of global variables to hold the state of the application
let rpiIp = "";                         // IP address of the Raspberry Pi
let pollingInterval = null;             // Interval for the monitoring loop
let isConnected = false;                // Flag to indicate if the connection is established
let rawMoisture = 0;                    // Latest raw moisture value from the sensor
let currentMoisturePercent = 0;         // Calculated moisture percentage based on calibration
let isIrrigating = false;               // Flag to indicate if the irrigation sequence is currently active

// Initialization: load calibration values from localStorage -> avoid losing calibration data on page refresh/reload
let calDry = localStorage.getItem('calDry') ? parseInt(localStorage.getItem('calDry')) : null;
let calWet = localStorage.getItem('calWet') ? parseInt(localStorage.getItem('calWet')) : null;

// Update the dashboard with the loaded calibration values or show "Not set" if they are not set
document.getElementById('val-dry').innerText = calDry !== null ? calDry : "Not set";
document.getElementById('val-wet').innerText = calWet !== null ? calWet : "Not set";

// Function to fetch the raw moisture value from RPi-1 (sensor)
async function fetchRawMoisture() {

    try {
        // RPi-1 (moisture sensor) listen on port 8080: do fetch to get the raw moisture value (GET request)
        const response = await fetch(`http://${rpiIp}:8080/moisture`);

        // Check if the response is OK 
        if (!response.ok) 
            throw new Error("Network response was not ok");

        // Parse the JSON response and return the raw moisture value
        const data = await response.json();
        return data.raw;
    } catch (error) {
        console.error("Error: impossible to fetch moisture:", error);
        return null;
    }
}

// Function to send commands to RPi-2 (actuators) for controlling LED, buzzer and pump
async function sendCommand(endpoint, payload) {

    try {
        // RPi-2 (actuators) listen on port 8081: do fetch to send the command with the payload (POST request)
        await fetch(`http://${rpiIp}:8081${endpoint}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
    } catch (error) {
        console.error(`Error: impossible to send command to ${endpoint}:`, error);
    }
}

// Function to update the connection status when the user clicks the "Connect" button
async function updateConnection() {

    // Get the IP address from the input field and update the global variable
    rpiIp = document.getElementById('ip-address').value;
    const statusBadge = document.getElementById('connection-status');
    
    // Try to fetch the raw moisture value to test the connection to RPi-1 (sensor)
    const test = await fetchRawMoisture();

    if (test !== null) {
        // If the fetch is successful, update the status badge to "Connected" and start the monitoring loop
        statusBadge.className = "badge online";
        statusBadge.innerText = "Connected";
        isConnected = true;

        // Clear any existing monitoring loop before starting a new one
        if (pollingInterval) 
            clearInterval(pollingInterval);
        pollingInterval = setInterval(monitoringLoop, 1000);
    } else {
        // Otherwise, show "Connection Failed" and stop any ongoing monitoring loop
        statusBadge.className = "badge offline";
        statusBadge.innerText = "Connection Failed";
        isConnected = false;

        // Clear any existing monitoring loop if the connection fails
        if (pollingInterval) 
            clearInterval(pollingInterval);
    }
}

// Functions for dry calibration
async function calibrateDry() {

    // Check if the connection is established 
    if (!isConnected) 
        return alert("Connect to RPi first!");

    // Fetch the raw moisture value
    let raw = await fetchRawMoisture();

    // If the fetch is successful, update the calibration value for dry, save it to localStorage and update the dashboard
    if (raw !== null) {
        calDry = raw;
        localStorage.setItem('calDry', calDry);
        document.getElementById('val-dry').innerText = calDry;
    }
}

// Functions for wet calibration
async function calibrateWet() {

    // Check if the connection is established
    if (!isConnected) 
        return alert("Connect to RPi first!");

    // Fetch the raw moisture value
    let raw = await fetchRawMoisture();

    // If the fetch is successful, update the calibration value for wet, save it to localStorage and update the dashboard
    if (raw !== null) {
        calWet = raw;
        localStorage.setItem('calWet', calWet);
        document.getElementById('val-wet').innerText = calWet;
    }
}

// Function to calculate the moisture percentage based on the raw value and the calibration values
function calculatePercentage(raw) {
    
    // Manage edge cases
    if (calDry === null || calWet === null || calDry === calWet) 
        return 0;

    // Calculate the percentage using the following formula
    let percent = ((calDry - raw) / (calDry - calWet)) * 100;

    // Clamp the percentage between 0 and 100
    if (percent < 0) percent = 0;
    if (percent > 100) percent = 100;

    return Math.round(percent);
}

// Function that represents the main monitoring loop, which is executed every second to fetch the raw moisture value, update the dashboard and evaluate the conditions for irrigation
async function monitoringLoop() {

    // If the irrigation sequence is active, skip the monitoring loop to avoid conflicts between the automatic updates and the irrigation process
    if (isIrrigating) 
        return; 

    // Fetch the raw moisture value from RPi-1 (sensor)
    rawMoisture = await fetchRawMoisture();

    // If the fetch fails, skip the rest of the loop to avoid errors in the dashboard updates and condition evaluation
    if (rawMoisture === null) 
        return;

    // Update the dashboard with the latest raw moisture value
    document.getElementById('raw-value').innerText = rawMoisture;

    // If both calibration values are set, calculate the moisture percentage, update the dashboard and evaluate the conditions for irrigation
    if (calDry !== null && calWet !== null) {
        currentMoisturePercent = calculatePercentage(rawMoisture);
        document.getElementById('current-moisture').innerText = currentMoisturePercent + "%";
        evaluateConditions(currentMoisturePercent);
    } else {
        // Otherwise, show "--%" for the moisture percentage and "Needs Calibration" 
        document.getElementById('current-moisture').innerText = "--%";
        document.getElementById('system-status').innerText = "Needs Calibration";
    }
}

// Function that evaluates the irrigation CONDITION-BASED (1° relationship) on the moisture percentage
function evaluateConditions(percent) {

    // Get the optimal and critical thresholds from the input fields and the system status element from the dashboard
    const optThresh = parseInt(document.getElementById('thresh-optimal').value);
    const critThresh = parseInt(document.getElementById('thresh-critical').value);
    const statusText = document.getElementById('system-status');

    // Check the conditions based on the defined thresholds and update the system status, LED color and buzzer state accordingly
    if (percent >= optThresh) {
        // 1. Optimal condition: green LED, buzzer off
        statusText.innerText = "Optimal";
        statusText.style.color = "#2ecc71";
        sendCommand("/led", { r: 0, g: 255, b: 0 });
        sendCommand("/buzzer", { state: 0 });

    } else if (percent > critThresh && percent < optThresh) {
        // 2. Warning condition: yellow LED, buzzer off
        statusText.innerText = "Warning! Drying...";
        statusText.style.color = "#f1c40f";
        sendCommand("/led", { r: 255, g: 255, b: 0 });
        sendCommand("/buzzer", { state: 0 });

    } else if (percent <= critThresh) {
        // 3. Critical condition: red LED, buzzer on
        statusText.innerText = "CRITICAL! Water needed...";
        statusText.style.color = "#e74c3c";
        sendCommand("/led", { r: 255, g: 0, b: 0 });
        sendCommand("/buzzer", { state: 1 });
        
        // Trigger the irrigation sequence
        triggerIrrigationSequence(); 
    }
}

// Function that triggers the irrigation sequence in an ORDER-BASED (2° relationship) manner
async function triggerIrrigationSequence() {

    // If the irrigation sequence is already active, do nothing to avoid conflicts and overlapping sequences
    if (isIrrigating) 
        return;

    isIrrigating = true;

    // Get the delay before pumping and the system status element from the dashboard
    const delaySec = parseInt(document.getElementById('irrigation-delay').value);
    const statusText = document.getElementById('system-status');

    // Show the waiting message with the defined delay before starting the irrigation process
    statusText.innerText = `Waiting ${delaySec}s before pumping...`;
    
    // 1. Delay before pumping 
    await new Promise(r => setTimeout(r, delaySec * 1000));

    // 2. Turn-off buzzer, set LED to blue and open the pump to start irrigation
    statusText.innerText = "IRRIGATING...";
    statusText.style.color = "#3498db";
    await sendCommand("/buzzer", { state: 0 });
    await sendCommand("/led", { r: 0, g: 0, b: 255 });
    await sendCommand("/pump", { position: 1 });

    // 3. Simulate the increase of moisture percentage during irrigation -> like water provided to soil
    let simulatedPercent = currentMoisturePercent;
    const targetPercent = parseInt(document.getElementById('irrigation-target').value);

    // Simulate the moisture increase every second until reaching the target percentage, updating the dashboard with the simulated value
    while (simulatedPercent < targetPercent) {
        await new Promise(r => setTimeout(r, 1000));
        simulatedPercent += 10; 
        if (simulatedPercent > 100) simulatedPercent = 100;
        document.getElementById('current-moisture').innerText = simulatedPercent + "% (sim.)";
    }

    // 4. Closing of the irrigation sequence
    statusText.innerText = "Irrigation complete";
    await sendCommand("/pump", { position: 0 });
    
    isIrrigating = false;
}

// Function to allow the user to force the irrigation sequence 
function forceIrrigation() {
    if (isConnected && !isIrrigating) 
        triggerIrrigationSequence();
}

// Function to save the settings (now just an alert)
function saveSettings() {
    alert("Settings saved!");
}