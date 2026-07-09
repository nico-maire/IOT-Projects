// app.js -> Dashboard: connection, calibration, monitoring loop

// Global state shared with ide.js (loaded after this file)
let rpiIp = "";                     // Current RPi IP address
let isConnected = false;            // Connection status
let pollingInterval = null;         // Interval ID for the monitoring loop
let rawMoisture = 0;                // Latest raw moisture value from the RPi
let currentMoisturePercent = 0;     // Latest calculated moisture percentage based on calibration

// Calibration points, persisted across sessions
let calDry = localStorage.getItem('calDry') ? parseInt(localStorage.getItem('calDry')) : null;
let calWet = localStorage.getItem('calWet') ? parseInt(localStorage.getItem('calWet')) : null;

// Display initial calibration values on the page
document.getElementById('val-dry').innerText = calDry !== null ? calDry : "Not set";
document.getElementById('val-wet').innerText = calWet !== null ? calWet : "Not set";

// Fetches the raw moisture value from the RPi
async function fetchRawMoisture() {
    try {
        // Fetch from the RPi's moisture endpoint at port 8080
        const res = await fetch(`http://${rpiIp}:8080/moisture`);

        if (!res.ok) 
            throw new Error();
        
        return (await res.json()).raw;
    } catch { 
        return null; 
    }
}

// Sends a command to the specified RPi port and endpoint with the given payload
async function sendCommand(port, endpoint, payload) {
    try {
        // Send a POST request to the RPi with the command parameters
        const res = await fetch(`http://${rpiIp}:${port}${endpoint}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        return res.ok;
    } catch { 
        return false; 
    }
}

// Updates the connection status by attempting to fetch the raw moisture value
async function updateConnection() {

    // Get the IP address from the input field and trim whitespace
    rpiIp = document.getElementById('ip-address').value.trim();
    const badge = document.getElementById('connection-status');
    const test  = await fetchRawMoisture();

    // If the test fetch is successful
    if (test !== null) {

        // Update the connection status badge to show "Connected"
        badge.className = "badge online";
        badge.innerText = "Connected";
        isConnected = true;
        
        // Discover services from the RPi and start the monitoring loop
        await discoverServices();
        if (pollingInterval) 
            clearInterval(pollingInterval);
        pollingInterval = setInterval(monitoringLoop, 1000);
    } else {
        // Otherwise, update the badge to show "Connection Failed" and reset state
        badge.className = "badge offline";
        badge.innerText = "Connection Failed";
        isConnected = false;
        
        // Clear the service registry and stop the monitoring loop
        serviceRegistry = [];
        renderRegistry();
        if (pollingInterval) 
            clearInterval(pollingInterval);
    }
}

// Continuously fetches the raw moisture value and updates the UI
async function monitoringLoop() {
    
    // Fetch the latest raw moisture value from the RPi
    const raw = await fetchRawMoisture();
    if (raw === null) 
        return;

    // Update the global raw moisture variable and display it on the page
    rawMoisture = raw;
    document.getElementById('raw-value').innerText = rawMoisture;

    // If both calibration points are set, calculate the moisture percentage and update the display and system status accordingly
    if (calDry !== null && calWet !== null) {
        currentMoisturePercent = calculatePercentage(rawMoisture);
        const moistureEl = document.getElementById('current-moisture');
        moistureEl.innerText = currentMoisturePercent + "%";
       
        // Determine the system status based on the current moisture percentage and update the status text and color accordingly
        const status =
            currentMoisturePercent >= 60 ? "Optimal" :
            currentMoisturePercent >= 30 ? "Warning! Drying..." : "CRITICAL! Need water...";
        document.getElementById('system-status').innerText = status;
        
        // Color the percentage: yellow for warning, red for critical, default blue for optimal
        moistureEl.style.color =
            currentMoisturePercent >= 60 ? '#3498db' :
            currentMoisturePercent >= 30 ? '#f39c12' : '#e74c3c';
    } else {
        // Otherwise, if calibration is not set, show "--%" and prompt the user to calibrate the system
        const moistureEl = document.getElementById('current-moisture');
        moistureEl.innerText = "--%";
        moistureEl.style.color = '#3498db';
        document.getElementById('system-status').innerText = "Needs Calibration";
    }
}

// Calculates the moisture percentage based on calibrated dry/wet points
function calculatePercentage(raw) {

    if (calDry === null || calWet === null || calDry === calWet) 
        return 0;
    return Math.round(Math.min(100, Math.max(0, ((calDry - raw) / (calDry - calWet)) * 100)));
}

// Function to calibrate the dry point
async function calibrateDry() {

    // Ensure we are connected to the RPi before attempting to fetch the raw moisture value for calibration
    if (!isConnected) 
        return alert("Connect to RPi first!");

    // Fetch the current raw moisture value from the RPi to use as the dry calibration point
    const raw = await fetchRawMoisture();

    // If a valid raw value is returned, set it as the dry calibration point, save it to localStorage and update the display
    if (raw !== null) { 
        calDry = raw; 
        localStorage.setItem('calDry', calDry); 
        document.getElementById('val-dry').innerText = calDry; 
    }
}

// Function to calibrate the wet point
async function calibrateWet() {

    // Ensure we are connected to the RPi before attempting to fetch the raw moisture value for calibration
    if (!isConnected) 
        return alert("Connect to RPi first!");

    // Fetch the current raw moisture value from the RPi to use as the wet calibration point
    const raw = await fetchRawMoisture();

    // If a valid raw value is returned, set it as the wet calibration point, save it to localStorage and update the display
    if (raw !== null) { 
        calWet = raw; 
        localStorage.setItem('calWet', calWet); 
        document.getElementById('val-wet').innerText = calWet; }
}
