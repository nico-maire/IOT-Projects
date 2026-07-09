// Open a Socket.IO connection to the Flask server
const socket = io();   // open a Socket.IO connection to the Flask server

// Drawflow editor instance, initialised later
let editor = null;     

// Global state 
let discoveredThings = {};      // map of Thing ID -> tweet data, populated from multicast
let discoveredServices = {};    // map of Service Name -> tweet data, populated from multicast
let discoveredRelations = [];   // array of relationship tweets received from Atlas
let runningApps = [];           // list of { name, startTime, status } for the status panel
let isScanning = true;          // true during the initial 5-second scan window
let currentAppName = null;      // filename of the currently loaded/saved app

// Sensor calibration data based on the specific sensors used in this deployment (empirically derived)
const SENSOR_CALIBRATION = {
    moisture: { rawDry: 0, rawWet: 130, unitMin: 0, unitMax: 100 },
    light:    { rawDark: 0, rawBright: 30, unitMin: 0, unitMax: 100 },
    temperature: { rawCold: 3079, rawHot: 4500, unitMin: 0, unitMax: 50 }
};

// Function to map a value from one range to another, used for sensor calibration
function mapValue(x, in_min, in_max, out_min, out_max) {
    return Math.round((x - in_min) * (out_max - out_min) / (in_max - in_min) + out_min);
}

// Function to convert a human-readable sensor value to a raw value
function toRaw(serviceName, humanValue, tempUnit) {
    
    const n = parseFloat(humanValue);
    if (isNaN(n)) 
        return 0;
    
    const srvLower = serviceName.toLowerCase();
    
    // Temperature: convert °F to °C if needed, then map to raw value using calibration data
    if (srvLower.includes('temp')) {
        const cal = SENSOR_CALIBRATION.temperature;
        const celsius = (tempUnit === '°F') ? (n - 32) * 5 / 9 : n;
        return mapValue(celsius, cal.unitMin, cal.unitMax, cal.rawCold, cal.rawHot);
    }

    // Moisture: map percentage to raw value using calibration data
    if (srvLower.includes('moisture')) {
        const cal = SENSOR_CALIBRATION.moisture;
        return mapValue(n, cal.unitMin, cal.unitMax, cal.rawDry, cal.rawWet);
    }

    // Light: map percentage to raw value using calibration data
    if (srvLower.includes('light') || srvLower.includes('ldr')) {
        const cal = SENSOR_CALIBRATION.light;
        return mapValue(n, cal.unitMin, cal.unitMax, cal.rawDark, cal.rawBright);
    }

    // Generic fallback: map percentage to a 0-17000 range (typical analog sensors)
    return Math.round((n / 100) * 17000);
}

// Human-readable ranges for moisture and light sensors, used for populating dropdowns and for terminal log summaries
const MOISTURE_RANGES = [
    { label: 'Critical  (0% - 20%)',   min: 0,  max: 20  },
    { label: 'Drying    (20% - 50%)',   min: 20, max: 50  },
    { label: 'Normal    (50% - 100%)',  min: 50, max: 100 }
];
const LIGHT_RANGES = [
    { label: 'Dark    (0% - 20%)',      min: 0,  max: 20  },
    { label: 'Normal (20% - 80%)',     min: 20, max: 80  },
    { label: 'Bright  (80% - 100%)',    min: 80, max: 100 }
];

// Return the display unit string for a given service name
function getUnit(serviceName) {
    
    return serviceName.toLowerCase().includes('temp') ? '°C' : '%';
}

// Identify a service as a sensor (condition type, 0 inputs, returns a value)
function isSensor(serviceName) {
    
    const s = serviceName.toLowerCase();
    return s.startsWith('read') || s.includes('moisture') || s.includes('light')  || s.includes('temp') || s.includes('ldr');
}

// Icon helper: map service name/type to an illustrative icons8 image URL
function getServiceImage(name, type) {
    
    const str = (name + ' ' + (type || '')).toLowerCase();
    
    // Icons just for the sensors and actuators we have in this deployment for testing; generic icons for anything else
    if (str.includes('moisture') || str.includes('soil'))  
        return 'https://img.icons8.com/fluency/96/water.png';
    if (str.includes('temp'))                              
        return 'https://img.icons8.com/fluency/96/thermometer.png';
    if (str.includes('led')  || str.includes('light'))    
        return 'https://img.icons8.com/fluency/96/idea.png';
    if (str.includes('pump') || str.includes('motor'))    
        return 'https://img.icons8.com/fluency/96/engine.png';
    if (str.includes('buzzer')|| str.includes('alarm'))   
        return 'https://img.icons8.com/fluency/96/siren.png';
    if (str.includes('ldr'))                              
        return 'https://img.icons8.com/fluency/96/sun.png';

    // Generic fallback icon
    return 'https://img.icons8.com/fluency/96/raspberry-pi.png'; 
}

// Terminal: append a timestamped log entry to the cyber terminal panel
function addTerminalLog(message, type = 'info') {
    
    const term = document.getElementById('terminal-output');
    if (!term) 
        return;

    // Generate a HH:MM:SS timestamp for the log entry
    const time = new Date().toLocaleTimeString([], { hour12: false });
   
    // Pick text colour based on severity
    const cls  = type === 'error' ? 'text-danger' : type === 'success' ? 'text-success' : 'text-info';
    const div  = document.createElement('div');
    div.className = 'log-entry';
    div.innerHTML = `<span class="log-time">[${time}]</span><span class="${cls}"> > ${message}</span>`;
    term.appendChild(div);
    term.scrollTop = term.scrollHeight; 
}

// Toast: show a Bootstrap toast notification with the given message
function showToast(message, colorClass = 'text-white') {
    
    const body = document.getElementById('toast-message');
    
    // Set the toast message and colour; default to white text if no class specified
    if (body) 
        body.innerHTML = `<span class="${colorClass}">${message}</span>`;
    const el = document.getElementById('liveToast');
    
    if (el) 
        // Auto-dismiss after 3.5 s
        new bootstrap.Toast(el, { delay: 3500 }).show(); 
}

// Empty-canvas: show or hide the empty-state watermark depending on whether any nodes exist
function checkEmptyCanvas() {
    
    const es = document.getElementById('canvas-empty-state');
    
    if (!es || !editor) 
        return;
    
    // Check if there are any nodes in the current canvas; show watermark if none, hide if some exist
    const hasNodes = Object.keys(editor.export().drawflow.Home.data).length > 0;
    es.style.display = hasNodes ? 'none' : 'block';
}

// Status pill: re-render the running-apps badge strip in the bottom status pill
function renderRunningApps() {
    
    const panel = document.getElementById('running-apps-panel');
    
    if (!panel) 
        return;
    if (!runningApps.length) {
        panel.innerHTML = '<span class="text-muted" style="font-size:0.8rem;">No apps running</span>';
        return;
    }
    
    // Build one clickable badge per running app; clicking it stops that app
    panel.innerHTML = runningApps.map((a, i) => {
        const cls = a.status === 'Active'  ? 'bg-success'
                  : a.status === 'Stopped' ? 'bg-secondary' : 'bg-warning';
          
        return `<span class="badge ${cls} me-1"
                      style="font-size:0.75rem;cursor:pointer;"
                      title="${a.name} started ${a.startTime}"
                      onclick="stopAppByIndex(${i})">
                  ${a.name} · ${a.status}
                </span>`;
    }).join('');
}

// Stop a specific app by its index in the runningApps array (called from badge onclick)
window.stopAppByIndex = function (i) {
    
    if (!runningApps[i]) 
        return;

    // Mark the app as stopped locally
    runningApps[i].status = 'Stopped';    
    
    // Render the status panel to reflect the change
    renderRunningApps();

    // Emit the stop command to the server: we send a general stop command that stops all apps
    socket.emit('stop_atlas_app');              

    // Log the stop action to the terminal with the app name for clarity
    addTerminalLog(`Stopped app: ${runningApps[i].name}`, 'error');

    // After a brief delay, update the main status indicator to show that no app is active 
    updateMainStatus('No App Active', 'bg-secondary');
};

// Update the main status indicator dot and label text
function updateMainStatus(text, dotClass) {
    
    const si = document.getElementById('status-indicator');
    const st = document.getElementById('status-text');
    
    if (si) 
        si.className = `status-dot ${dotClass} me-2`; 
    if (st) 
        st.textContent = text;
}

// Startup scan: wait 5 seconds for Atlas multicast tweets to arrive before rendering the UI
console.log('[Atlas IDE] Scanning Smart Space...');
setTimeout(() => {

    // End the scanning phase
    isScanning = false;      
                
    // Fade out the loading overlay
    document.getElementById('scanning-overlay')?.classList.add('fade-out');

    // Populate Things, Services, Relationships tabs with discovered data
    renderAll();

    // Initialise the drag-and-drop canvas editor
    initDrawflow();

    // Request the list of saved .iot files from the server to populate the Apps sidebar
    socket.emit('get_saved_apps');

    // Log completion to the terminal
    addTerminalLog('Smart Space scan complete: IDE ready', 'success');
}, 5000);

// Tweet listener: handle incoming Atlas tweet forwarded by the server over Socket.IO
socket.on('new_atlas_tweet', (data) => {

    // Discard any malformed tweets
    if (!data || !data['Tweet Type']) 
        return;

    const type = data['Tweet Type'];

    // Store/update thing metadata keyed by Thing ID, store/update service metadata keyed by name, append relationship tweets to an array
    if (type === 'Identity_Thing' || type === 'Thing_Identity') {
        const id = data['Thing ID'];
        
        if (id) 
            discoveredThings[id] = data;
    } else if (type === 'Service') {
        const name = data['Name'] || data['Service Name'];
        
        if (name) 
            discoveredServices[name] = data;
    } else if (type === 'Relationship') {
        discoveredRelations.push(data); 
    }

    if (!isScanning) 
        renderAll();  
});

// Tab renderers: re-render all four informational tabs and the service palette
function renderAll() {
    
    renderThingsTab();
    renderServicesTab();
    renderRelationshipsTab();
    renderServicePalette();
}

// Render the Things tab: one table row per discovered Atlas Thing
function renderThingsTab() {
    
    const pane = document.getElementById('things-pane');
    if (!pane) 
        return;
    
    // Convert the discoveredThings map to an array for easier iteration
    const arr = Object.values(discoveredThings);
    
    // If no things were discovered, show a message instead of an empty table
    if (!arr.length) {
        pane.innerHTML = `<h3>Things</h3><p class="text-muted">No things discovered yet. Searching...</p>`;
        return;
    }
    
    // Build an HTML table with one row per thing, showing Thing ID, Name, Model and a badge with the count of associated services
    let html = `<h3>Things</h3>
    <div class="table-responsive mt-3">
      <table class="table table-dark table-hover border atlas-table">
        <thead><tr>
          <th>Thing ID</th><th>Name</th><th>Model</th><th>N° of Services</th>
        </tr></thead><tbody>`;

    arr.forEach(t => {
        
        // Count how many discovered services belong to this thing
        const n = Object.values(discoveredServices).filter(s => s['Thing ID'] === t['Thing ID']).length;
        html += `<tr>
          <td><code>${t['Thing ID'] || '-'}</code></td>
          <td>${t['Name'] || '-'}</td>
          <td>${t['Model'] || '-'}</td>
          <td><span class="badge bg-info">${n}</span></td>
        </tr>`;
    });

    html += `</tbody></table></div>`;
    pane.innerHTML = html;
}

// Render the Services tab: one sub-table per thing, services sorted alphabetically
function renderServicesTab() {
    
    const pane = document.getElementById('services-pane');
    if (!pane) 
        return;
    
    // Sort all services alphabetically by name
    const arr = Object.values(discoveredServices).sort((a, b) => (a['Name'] || '').localeCompare(b['Name'] || ''));
    
    // If no services were discovered, show a message instead of an empty table
    if (!arr.length) {
        pane.innerHTML = `<h3>Services</h3><p class="text-muted">No services discovered yet. Searching...</p>`;
        return;
    }

    // Group services by their parent Thing ID
    const byThing = {};
    arr.forEach(s => {
        const tid = s['Thing ID'] || 'Unknown';
        if (!byThing[tid]) byThing[tid] = [];
        byThing[tid].push(s);
    });

    // For each thing, render a sub-table of its services with columns for Service Name, Type and Description
    let html = `<h3>Services</h3>`;
    Object.entries(byThing).forEach(([thingId, services]) => {
        html += `<h6 class="text-info mt-3 mb-1"><i class="fa-solid fa-microchip me-2"></i>${thingId}</h6>
        <div class="table-responsive mb-3">
          <table class="table table-dark table-hover border atlas-table">
            <thead><tr>
              <th>Service Name</th><th>Type</th><th>Description</th>
            </tr></thead><tbody>`;
        services.forEach(s => {
            
            // Detect sensors by type string or by naming convention (prefix)
            const isSens = (s['Type'] || '').toLowerCase().includes('sensor') ||
                           (s['Type'] || '').toLowerCase().includes('condition') ||
                           isSensor(s['Name'] || '');
            
            // Badge blue for sensors, yellow for actuators
            const badgeCls = isSens ? 'bg-info' : 'badge-actuator';  
            html += `<tr>
              <td><img src="${getServiceImage(s['Name'], s['Type'])}" class="palette-img">
                  ${s['Name'] || '-'}</td>
              <td><span class="badge ${badgeCls}">${s['Type'] || '-'}</span></td>
              <td>${s['Description'] || '-'}</td>
            </tr>`;
        });
        html += `</tbody></table></div>`;
    });
    pane.innerHTML = html;
}

// Render the Relationships tab: currently shows a notice about DDL limitations
function renderRelationshipsTab() {
    
    const pane = document.getElementById('relationships-pane');
    if (!pane) 
        return;

    pane.innerHTML = `
        <h3>Relationships</h3>
        <div class="alert alert-secondary mt-3" role="alert">
            <i class="fa-solid fa-triangle-exclamation me-2"></i>
            <strong>Not available in this version</strong><br>
            This tab is intentionally left empty due to current IoT-DDL constructor limitations.
            Relationship definitions (order-based and condition-based) are handled directly.
        </div>`;
}

// Populate the left-side service palette with draggable items for each discovered service
function renderServicePalette() {
    
    const palette = document.getElementById('service-palette');
    if (!palette) 
        return;
    
    // Sort services alphabetically before rendering
    const arr = Object.values(discoveredServices).sort((a, b) => (a['Name'] || '').localeCompare(b['Name'] || ''));

    // Clear existing items before re-rendering
    palette.innerHTML = '';  

    // Create a draggable list item for each service, storing the service name in a data attribute for use during drag-and-drop
    arr.forEach(s => {
        const li = document.createElement('li');
        li.className = 'list-group-item bg-dark text-white border-secondary drag-drawflow';

        // Enable HTML5 drag-and-drop
        li.draggable = true;    
        
        // Store service name for drop handler
        li.setAttribute('data-node', s['Name']); 
        li.innerHTML = `<img src="${getServiceImage(s['Name'], s['Type'])}" class="palette-img"><span>${s['Name']}</span>`;
        palette.appendChild(li);
    });
}

// Drawflow init: set up the Drawflow canvas, drag-drop logic and all toolbar button handlers
function initDrawflow() {
    
    const container = document.getElementById('drawflow');
    if (!container) 
        return;

    // Create the Drawflow editor instance, enable rerouting and mount it to the DOM
    editor = new Drawflow(container);   
    editor.reroute = true;              
    editor.start();                     

    // Required for allowing drops onto the canvas
    container.addEventListener('dragover', e => e.preventDefault());  

    // Drop
    container.addEventListener('drop', e => {
        e.preventDefault();
        const nodeName = e.dataTransfer.getData('node');               
        if (!nodeName || !discoveredServices[nodeName]) 
            return;        

        const srv = discoveredServices[nodeName];                       // service metadata object
        const imgSrc = getServiceImage(srv['Name'], srv['Type']);       // icon for this service
        const nLower = nodeName.toLowerCase();                          // lowercased name for comparisons
        const rect = editor.precanvas.getBoundingClientRect();          // canvas bounding box
        const zoom = editor.zoom;                                       // current canvas zoom level

        // Convert screen coordinates to canvas-space coordinates
        const pos_x  = (e.clientX - rect.left) / zoom;
        const pos_y  = (e.clientY - rect.top)  / zoom;

        // HTML for the node's interactive controls
        let inputHtml = '';  

        // 1. SENSOR: Atlas gets no argument
        if (isSensor(nodeName)) {
            const isTemp = nodeName.toLowerCase().includes('temp');
            
            // Temperature node: °C/°F toggle + numeric threshold input
            if (isTemp) {
                
                inputHtml = `
            <div class="d-flex flex-column align-items-center w-100 gap-1 mt-1">
                <small class="text-muted text-center" style="font-size:0.68rem;">
                    Run next node only if value is:
                </small>
                <select df-operator
                    class="form-select form-select-sm bg-dark text-white border-secondary text-center"
                    style="width:90%;">
                    <option value=">">&gt; (greater than)</option>
                    <option value="<">&lt; (less than)</option>
                </select>
                <div class="input-group input-group-sm" style="width:90%;">
                    <input type="number" df-value
                        class="form-control bg-dark text-white border-secondary text-center"
                        placeholder="e.g. 25" min="-50" max="150" step="0.5"
                        style="color:#fff;"
                        onfocus="this.style.color='#fff'" />
                    <select df-temp-unit
                        class="form-select form-select-sm bg-secondary text-white border-secondary"
                        style="width:72px;min-width:72px;flex:0 0 72px;padding-right:22px;">
                        <option value="°C">°C</option>
                        <option value="°F">°F</option>
                    </select>
                </div>
            </div>`;
            } else {

                // Moisture / Light node: range-based dropdown
                const isMoisture = nodeName.toLowerCase().includes('moisture');
                const ranges      = isMoisture ? MOISTURE_RANGES : LIGHT_RANGES;
                const optionsHtml = ranges.map(r =>
                    `<option value="${r.min}">${r.label}</option>`
                ).join('');

                inputHtml = `
            <div class="d-flex flex-column align-items-center w-100 gap-1 mt-1">
                <small class="text-muted text-center" style="font-size:0.68rem;">
                    Run next node only if range is:
                </small>
                <select df-value df-range="true"
                    class="form-select form-select-sm bg-dark text-white border-secondary text-center"
                    style="width:90%;">
                    <option value="" disabled selected>Choose an option…</option>
                    ${optionsHtml}
                </select>
            </div>`;
            }

        } else if (nLower.includes('setled') || nLower.includes('led')) {
            
            // LED actuator: colour-selection dropdown
            inputHtml = `
            <select df-value class="form-select form-select-sm bg-dark text-white border-secondary text-center mt-2">
                <option value="" disabled selected>Choose an option…</option>
                <option value="0">Off</option>
                <option value="1">Red</option>
                <option value="2">Yellow</option>
                <option value="3">Green</option>
                <option value="4">Blue</option>
            </select>`;

        } else if (nLower.includes('setpump') || nLower.includes('pump') || nLower.includes('valve')) {
            
            // Pump actuator: on/off dropdown
            inputHtml = `
            <select df-value class="form-select form-select-sm bg-dark text-white border-secondary text-center mt-2">
                <option value="" disabled selected>Choose an option…</option>
                <option value="0">Closed (off)</option>
                <option value="1">Open (on)</option>
            </select>`;

        } else if (nLower.includes('setbuzzer') || nLower.includes('buzzer') || nLower.includes('alarm')) {
            
            // Buzzer actuator: silence/sound dropdown
            inputHtml = `
            <select df-value class="form-select form-select-sm bg-dark text-white border-secondary text-center mt-2">
                <option value="" disabled selected>Choose an option…</option>
                <option value="0">Silence (off) </option>
                <option value="1">Sound (on)</option>
            </select>`;

        } else {
            
            // Generic actuator: binary on/off dropdown
            inputHtml = `
            <select df-value class="form-select form-select-sm bg-dark text-white border-secondary text-center mt-2">
                <option value="" disabled selected>Choose an option…</option>
                <option value="0">0 (Off)</option>
                <option value="1">1 (On)</option>
            </select>`;
        }

        // Build the complete node inner HTML including the delete button and controls
        const nodeHtml = `
        <div class="node-delete-btn"
             onmousedown="event.stopPropagation();event.preventDefault();"
             onclick="deleteCurrentNode(this)">
            <i class="fa-solid fa-xmark"></i>
        </div>
        <div class="d-flex flex-column align-items-center position-relative w-100">
            <div class="d-flex align-items-center justify-content-center w-100 title-box border-bottom border-secondary pb-1">
                <img src="${imgSrc}" style="width:22px;height:22px;object-fit:contain;margin-right:6px;pointer-events:none;">
                <strong class="text-truncate" style="font-size:0.78rem;max-width:120px;" title="${nodeName}">${nodeName}</strong>
            </div>
            ${inputHtml}
        </div>`;

        // Add the node to the Drawflow canvas; initial data object acts as a placeholder
        const isTemp = nodeName.toLowerCase().includes('temp');
        const defaultVal = isTemp ? '' : '50';
        const newNodeId = editor.addNode(nodeName, 1, 1, pos_x, pos_y, 'node-class', { operator: '>', value: defaultVal }, nodeHtml);
        
        // Reset selects to show placeholder: actuators always, range sensors always
        const isRangeNode = nodeName.toLowerCase().includes('moisture') ||
                            nodeName.toLowerCase().includes('light') ||
                            nodeName.toLowerCase().includes('ldr');
        if (!isSensor(nodeName) || isRangeNode) {
            setTimeout(() => {
                const el = document.querySelector(`#node-${newNodeId} [df-value]`);
                if (el && el.tagName === 'SELECT')
                    el.value = '';
            }, 0);
        }
        checkEmptyCanvas();                        
        addTerminalLog(`Added node: ${nodeName}`, 'info');
    });

    // Store the dragged service name in the dataTransfer payload on drag start
    document.addEventListener('dragstart', e => {
        const item = e.target.closest('.drag-drawflow');
        if (item) 
            e.dataTransfer.setData('node', item.getAttribute('data-node'));
    });

    // Update the empty-state watermark whenever a node is removed
    editor.on('nodeRemoved', () => checkEmptyCanvas());

    // Activate: convert the canvas topology to an execution plan and send it to the server for deployment to Atlas
    document.getElementById('btn-activate')?.addEventListener('click', () => {

        // Get all nodes from the canvas
        const nodes = editor.export().drawflow.Home.data;

        // Convert canvas topology to execution steps
        const plan  = buildExecutionPlan(nodes);          

        if (!plan.length) {
            showToast('<i class="fa-solid fa-triangle-exclamation me-1"></i> Canvas is empty, nothing to deploy', 'text-warning');
            return;
        }

        // Update the main status indicator to show that deployment is in progress
        updateMainStatus('Deploying...', 'bg-warning');

        // Send execution plan to server for Atlas dispatch
        socket.emit('deploy_atlas_app', plan); 

        // Register this app in the running apps list for the status panel
        const name = currentAppName
            || document.getElementById('app-name-input')?.value.trim()
            || 'Unnamed App';
        const now = new Date().toLocaleTimeString([], { hour12: false });
        runningApps.push({ name, startTime: now, status: 'Active' });
        renderRunningApps();

        addTerminalLog(`Deploying "${name}" → ${plan.length} step(s)`, 'success');
        
        // Log a human-readable summary of each step to the terminal
        plan.forEach(step => {
            if (step.type === 'sensor_condition') {
                addTerminalLog(`  [SENSOR]  ${step.serviceName}()  →  if ${step.operator === 'range' ? 'range: ' + step.humanThreshold : 'value ' + step.operator + ' ' + step.humanThreshold + step.unit} → run next`, 'info');
            } else {
                addTerminalLog(`  [ACTION]  ${step.serviceName}(${step.value})`, 'info');
            }
        });

        // Update status after brief delay
        setTimeout(() => updateMainStatus(`Active: ${name}`, 'bg-primary'), 1200);  
        showToast('<i class="fa-solid fa-rocket me-1"></i> App deployed to Atlas!', 'text-success');
    });

    // Stop: send a stop command to the server, mark all active apps as stopped, and update the status indicator
    document.getElementById('btn-stop')?.addEventListener('click', () => {
       
        // Update the main status indicator immediately to show that stopping is in progress
        updateMainStatus('Stopping...', 'bg-danger');

        // Send safe-stop to all actuators
        socket.emit('stop_atlas_app'); 

        // Mark all apps as stopped locally
        runningApps.forEach(a => { if (a.status === 'Active') a.status = 'Stopped'; }); 
        renderRunningApps();

        // Log the stop action to the terminal
        addTerminalLog('Stop command sent', 'error');
        setTimeout(() => updateMainStatus('No App Active', 'bg-secondary'), 1200);
        showToast('<i class="fa-solid fa-stop me-1"></i> App Stopped', 'text-danger');
    });

    // Clear: clear the canvas and reset the empty-state watermark
    document.getElementById('btn-clear')?.addEventListener('click', () => {
        editor.clear();          
        checkEmptyCanvas();      
        addTerminalLog('Canvas cleared', 'info');
    });

    // Save: serialize the canvas to JSON and send it to the server for saving to disk; filename is taken from the input field with sanitisation
    document.getElementById('btn-finalize')?.addEventListener('click', () => {
        const nameInput = document.getElementById('app-name-input');
        
        // Strip special characters; fallback to default name if blank
        let appName = (nameInput?.value.trim() || '').replace(/[^a-zA-Z0-9_\-]/g, '') || 'my_iot_app';
        
        // Enforce .iot extension per spec
        if (!appName.endsWith('.iot')) 
            appName += '.iot';  

        // Remember filename for subsequent saves
        currentAppName = appName;       
        if (nameInput) 
            nameInput.value = appName;

        // Serialise the Drawflow canvas to JSON
        const exportData = editor.export();                 
        
        // Attach metadata
        exportData._meta = { name: appName, savedAt: new Date().toISOString() }; 

        // Send to server for disk write
        socket.emit('save_app_file', { name: appName, data: exportData });        
        
        // Log the save action to the terminal and show a toast notification; refresh the saved apps list
        addTerminalLog(`Saved: "${appName}"`, 'success');
        showToast(`<i class="fa-solid fa-floppy-disk me-1"></i> Saved as ${appName}`, 'text-primary');
        setTimeout(() => socket.emit('get_saved_apps'), 600); 
    });

    // Zoom / Fullscreen
    document.getElementById('btn-zoom-in')?.addEventListener('click',    () => editor.zoom_in());
    document.getElementById('btn-zoom-out')?.addEventListener('click',   () => editor.zoom_out());
    document.getElementById('btn-zoom-reset')?.addEventListener('click', () => editor.zoom_reset());
    document.getElementById('btn-fullscreen')?.addEventListener('click', () => {
        const el = document.getElementById('apps-pane');
        if (!document.fullscreenElement) el?.requestFullscreen().catch(console.error);
        else document.exitFullscreen();
    });

    // Saved apps: request a fresh app list whenever the user switches to the Apps tab
    document.getElementById('apps-tab')?.addEventListener('click', () => socket.emit('get_saved_apps'));

    // Populate the sidebar saved-apps list when the server sends the file listing
    socket.on('saved_apps_list', (files) => {
        const list = document.getElementById('saved-apps-list');
        
        if (!list) 
            return;
        list.innerHTML = ''; 
        
        // If no files, show a placeholder message instead of an empty list
        if (!files?.length) {
            list.innerHTML = '<li class="list-group-item bg-dark text-muted border-secondary text-center">No saved apps</li>';
            return;
        }

        // Create a list item for each saved .iot file, with a double-click handler to load the app and a delete button to remove it
        files.forEach(file => {
            const li = document.createElement('li');
            li.className = 'list-group-item bg-dark text-white border-secondary list-group-item-action d-flex justify-content-between align-items-center';
            li.style.cursor = 'pointer';
            li.innerHTML = `
                <span><i class="fa-solid fa-file-code text-info me-2"></i>${file}</span>
                <button class="btn btn-sm btn-outline-danger py-0 px-1 delete-app-btn" data-file="${file}" title="Delete">
                    <i class="fa-solid fa-trash-can" style="font-size:0.7rem;"></i>
                </button>`;
            
            // Double-click to load the app into the editor
            li.addEventListener('dblclick', () => {
                // Emit load event to server with the filename
                socket.emit('load_app_file', file);

                // Log the load action to the terminal
                addTerminalLog(`Loading "${file}"...`, 'info');
            });

            // Delete button: confirm before sending delete event to server
            li.querySelector('.delete-app-btn').addEventListener('click', e => {
                e.stopPropagation();  
                if (confirm(`Delete "${file}"?`)) 
                    socket.emit('delete_app_file', file);
            });
            list.appendChild(li);
        });
    });

    // Import the loaded app's Drawflow JSON into the canvas editor
    socket.on('app_file_loaded', (res) => {
        if (!res?.data) 
            return;

        // Remove any existing nodes before importing
        editor.clear();     
        
        // Restore the full canvas from the saved JSON
        editor.import(res.data);

        // Track as the current file for future saves
        currentAppName = res.filename;
        
        const ni = document.getElementById('app-name-input');
        if (ni) 
            ni.value = res.filename;  
        
        // Log the successful load action to the terminal and show a toast notification; refresh the saved apps list
        addTerminalLog(`Loaded: ${res.filename}`, 'success');
        showToast(`<i class="fa-solid fa-folder-open me-1"></i> Loaded ${res.filename}`, 'text-info');
        checkEmptyCanvas();
    });

    // Notify the user if the server-side save failed
    socket.on('save_app_ack', (res) => {
        if (!res?.ok) {
            addTerminalLog(`Save error: ${res?.error || 'unknown'}`, 'error');
            showToast(`<i class="fa-solid fa-triangle-exclamation me-1"></i> Save failed: ${res?.error || 'unknown'}`, 'text-danger');
        }
    });

    // Show an error toast if the server could not load the requested file
    socket.on('app_load_error', (res) => {
        addTerminalLog(`Load error for "${res?.filename}": ${res?.error || 'unknown'}`, 'error');
        showToast(`<i class="fa-solid fa-triangle-exclamation me-1"></i> Could not load "${res?.filename}"`, 'text-danger');
    });

    checkEmptyCanvas();  // initial check — canvas is empty at startup
}

// Returns an ordered array of steps for the server
function buildExecutionPlan(nodes) {
    
    // Build adjacency list and in-degree map from Drawflow node connections
    const adj   = {};
    const inDeg = {};
    Object.keys(nodes).forEach(id => { adj[id] = []; inDeg[id] = 0; });
    Object.values(nodes).forEach(node => {
        Object.values(node.outputs || {}).forEach(out => {
            (out.connections || []).forEach(conn => {
                const tid = String(conn.node);
                adj[String(node.id)].push(tid);           
                inDeg[tid] = (inDeg[tid] || 0) + 1;      
            });
        });
    });
    
    const queue  = Object.keys(nodes).filter(id => !(inDeg[id] || 0));
    const sorted = [];
    while (queue.length) {
        const id = queue.shift();
        sorted.push(id);
        adj[id].forEach(nid => { if (!--inDeg[nid]) queue.push(nid); });
    }
    Object.keys(nodes).forEach(id => { if (!sorted.includes(id)) sorted.push(id); });

    const plan = [];
    sorted.forEach(id => {
        
        const node = nodes[id];
        if (!node) 
            return;
        
        const serviceName = node.name;                           // Atlas service name stored in node
        const srvInfo = discoveredServices[serviceName];         // look up service metadata
        
        if (!srvInfo) 
            return;                                   

        // Read live DOM values: Drawflow does not reliably sync node.data after user interaction
        const nodeEl = document.getElementById(`node-${id}`);
        const opEl = nodeEl?.querySelector('[df-operator]');            // condition operator dropdown
        const valEl = nodeEl?.querySelector('[df-value]');              // threshold / value input or select
        const tempUnitEl = nodeEl?.querySelector('[df-temp-unit]');     // °C or °F unit selector
        const opLive = opEl?.value || '>';                              // default to '>' if selector not rendered
        const valLive = valEl?.value ?? '20';                           // default threshold value
        const tempUnit = tempUnitEl?.value || '°C';                     // default temperature unit

        const thingId = srvInfo['Thing ID'] || '';
        const spaceId = srvInfo['Space ID'] || 'MySmartSpace_IoTalianos';  

        // Determine if this node is a sensor or an actuator based on naming convention and service type
        if (isSensor(serviceName)) {

            const srvLower = serviceName.toLowerCase();
            const isTemp = srvLower.includes('temp');
            const isMoisture = srvLower.includes('moisture');
            const isLight = srvLower.includes('light') || srvLower.includes('ldr');
            const isRangeSensor = isMoisture || isLight;
            
            // For range sensors, the operator is always 'range' and the value is the selected range label; for temperature sensors, use the selected operator and numeric threshold
            if (isRangeSensor) {
                
                // Range sensor: valLive is the min% of the selected range
                const ranges = isMoisture ? MOISTURE_RANGES : LIGHT_RANGES;
                const minVal = parseFloat(valLive);
                const rangeObj = ranges.find(r => r.min === minVal) || ranges[0];
                const rawMin = toRaw(serviceName, rangeObj.min, '');
                const rawMax = toRaw(serviceName, rangeObj.max, '');

                plan.push({
                    type:            'sensor_condition',
                    serviceName,
                    thingId,
                    spaceId,
                    operator:        'range',
                    rawThreshold:    rawMin,
                    rawThresholdMax: rawMax,
                    humanThreshold:  rangeObj.label.trim(),
                    unit:            ''
                });
            } else {
                
                // Temperature: standard operator + threshold
                plan.push({
                    type:           'sensor_condition',
                    serviceName,
                    thingId,
                    spaceId,
                    operator:       opLive,
                    rawThreshold:   toRaw(serviceName, valLive, tempUnit),
                    humanThreshold: valLive,
                    unit:           tempUnit
                });
            }
        } else {
            
            // Build an action step; parse value as integer (0 or 1 for actuators)
            const intVal  = parseInt(valLive, 10);
            
            plan.push({
                type: 'action',
                serviceName,
                thingId,
                spaceId,
                value: isNaN(intVal) ? 0 : intVal  
            });
        }
    });

    return plan;
}

// Delete node: called from the node's delete button (onclick in node HTML)
window.deleteCurrentNode = function (btn) {
    
    const nodeEl = btn.closest('.drawflow-node');
    if (!nodeEl || !editor) 
        return;
    
    editor.removeNodeId(nodeEl.id);  // Drawflow node IDs are already in "node-N" format
};

// Palette filter: live-filter the service palette as the user types in the search box
document.addEventListener('input', e => {
    
    if (e.target.id !== 'service-search') 
        return;
    
    const term = e.target.value.toLowerCase();
    
    document.querySelectorAll('#service-palette .drag-drawflow').forEach(item => {
        item.style.display = item.textContent.toLowerCase().includes(term) ? '' : 'none';
    });
});

// Cyber tooltip: show a floating info tooltip when hovering over palette items or canvas nodes
document.addEventListener('mousemove', e => {
    
    const tooltip = document.getElementById('cyber-tooltip');
    if (!tooltip) 
        return;
    
    const dragItem = e.target.closest('.drag-drawflow');   
    const nodeItem = e.target.closest('.drawflow-node');   
    let nodeName = null;

    if (dragItem) {
        nodeName = dragItem.getAttribute('data-node');                    
    } else if (nodeItem) {
        const tb = nodeItem.querySelector('.title-box strong');
        
        if (tb) 
            nodeName = tb.getAttribute('title') || tb.textContent.trim();  
    }
    if (nodeName && discoveredServices[nodeName]) {
        const srv = discoveredServices[nodeName];
        
        tooltip.innerHTML = `
            <div class="fw-bold mb-1 border-bottom border-secondary pb-1">${nodeName}</div>
            <div><span class="text-info">Type:</span> ${srv['Type'] || '-'}</div>
            <div><span class="text-warning">Thing:</span> ${srv['Thing ID'] || '-'}</div>
            <div><span class="text-muted">Desc:</span> ${srv['Description'] || '-'}</div>`;
        tooltip.style.left = `${e.clientX + 15}px`;
        tooltip.style.top  = `${e.clientY + 15}px`;
        tooltip.classList.remove('d-none');
    } else {
        tooltip.classList.add('d-none'); 
    }
});

// Hide tooltip immediately when a drag starts to avoid it being stuck on-screen
document.addEventListener('dragstart', () =>
    document.getElementById('cyber-tooltip')?.classList.add('d-none'));

// 3D parallax grid: apply a subtle 3D tilt to the background grid as the mouse moves over the canvas
document.getElementById('drawflow')?.addEventListener('mousemove', e => {
    const grid = document.getElementById('grid-3d');
    if (!grid) 
        return;
    
    const xAxis = (window.innerWidth  / 2 - e.pageX) / 100;  
    const yAxis = (window.innerHeight / 2 - e.pageY) / 100;
    grid.style.transform = `rotateY(${xAxis}deg) rotateX(${yAxis}deg) translateZ(-100px)`;
});