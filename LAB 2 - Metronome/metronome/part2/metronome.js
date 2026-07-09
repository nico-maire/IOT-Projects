// URL is built from the IP shown in the input field; it's updated clicking "Connect"
let baseUrl = `http://${document.getElementById('ip-address').value}:8080`;

// Pressing 'Enter' inside the IP field to trigger connection
document.getElementById("ip-address").addEventListener("keypress", function (event) {
    if (event.key === "Enter") {
        event.preventDefault();
        updateConnection();
    }
});

// Reads the IP address from the input field, rebuilds baseUrl and connects to it
function updateConnection() {
    const ipInput = document.getElementById('ip-address').value.trim();
    if (ipInput !== "") {
        baseUrl = `http://${ipInput}:8080`;
        fetchData();
    }
}

// Fetches data from three endpoints (bpm, bpm/min, bpm/max) and updates values)
async function fetchData() {

    // Get the status badge element (connected/disconnected)
    const statusBadge = document.getElementById('connection-status');

    try {

        // Fetch all endpoints
        let resBpm = await fetch(`${baseUrl}/bpm`);
        let resMin = await fetch(`${baseUrl}/bpm/min`);
        let resMax = await fetch(`${baseUrl}/bpm/max`);

        // Check if all responses are OK 
        if (resBpm.ok && resMin.ok && resMax.ok) {
            
            // Update the three values of BPM with the response text 
            document.getElementById('current-bpm').innerText = await resBpm.text();
            document.getElementById('min-bpm').innerText = await resMin.text();
            document.getElementById('max-bpm').innerText = await resMax.text();

            // Set status as "connected" 
            statusBadge.innerText = "Connected";
            statusBadge.className = "badge online";
        } else {
            throw new Error("Error: response is not OK");
        }
    } catch (error) {

        // Network error or non-OK response; set status mark as "disconnected"
        statusBadge.innerText = "Disconnected";
        statusBadge.className = "badge offline";

        // Reset all values to "--" to indicate no data
        document.getElementById('current-bpm').innerText = "--";
        document.getElementById('min-bpm').innerText = "--";
        document.getElementById('max-bpm').innerText = "--";
    }
}

// Reads the value from the BPM input field and sends it to the device via PUT /bpm
async function setBPM() {

    // Parse the input as an integer; if it's not a valid number, ignore the request
    const newBpm = parseInt(document.getElementById('new-bpm').value);
    if (isNaN(newBpm)) 
        return;

    try {
        
        // Send the new BPM value as plain text in the request body, using PUT /bpm
        await fetch(`${baseUrl}/bpm`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'text/plain'
            }, 
            body: String(newBpm)
        });

        // Clear the input field after a successful update 
        document.getElementById('new-bpm').value = '';

        // Refresh the dashboard immediately to reflect the new BPM
        fetchData();
    } catch (error) {
        console.error("Error: impossible to set BPM: ", error);
    }
}

// Deletes the minimum BPM value stored on the device by sending a DELETE request to /bpm/min
async function deleteMin() {
    try {

        // Send a DELETE request to /bpm/min to reset the minimum BPM
        await fetch(`${baseUrl}/bpm/min`, { 
            method: 'DELETE' 
        }); 

        // Refresh the dashboard immediately to reflect the reset minimum BPM
        fetchData(); 
    } catch (error) {
        console.error("Error: impossible to reset minimum BPM: ", error);
    }
}

// Deletes the maximum BPM value stored on the device by sending a DELETE request to /bpm/max
async function deleteMax() {
    try {

        // Send a DELETE request to /bpm/max to reset the maximum BPM
        await fetch(`${baseUrl}/bpm/max`, { 
            method: 'DELETE' 
        });

        // Refresh the dashboard immediately to reflect the reset maximum BPM
        fetchData(); 
    } catch (error) {
        console.error("Error: impossible to reset maximum BPM: ", error);
    }
}

// Initial fetch to populate the dashboard as soon as the page loads, then refresh every 1 second
fetchData();
setInterval(fetchData, 1000);