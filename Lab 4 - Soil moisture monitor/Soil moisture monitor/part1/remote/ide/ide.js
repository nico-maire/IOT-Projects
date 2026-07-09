// ide.js – Graphical IDE: service discovery, composer, relation queue, and application execution
// Note: done with the help of AI tools to assist in the implementation in the rendering and the rendering logic of the graphical elements of the IDE interface

// Global state
let serviceRegistry = [];                    // Discovered services from RPi(s)
let relationQueue   = [];                    // User-defined relations to execute
const ACTUATOR_RPIS = ["RPi-2"];             // RPis that host actuators

// Human-readable value ranges shown in the registry table
const PARAM_RANGES = {
    r: "0-255", g: "0-255", b: "0-255",
    state: "0-1",
    position: "0-1"
};

// Endpoint mapping for actuators: maps service names to their corresponding API endpoints on the RPi
const ENDPOINT_MAP = { SetLED: "/led", SetBuzzer: "/buzzer", SetPump: "/pump" };

// Discovers available services from the RPi by querying known ports and updates the registry and dropdowns
async function discoverServices() {
    serviceRegistry = [];
    for (const port of [8080, 8081]) {
        try {
            // Fetch the list of services from the RPi's /services endpoint at the given port
            const res = await fetch(`http://${rpiIp}:${port}/services`);

            if (!res.ok) 
                throw new Error();

            // Append the discovered services to the global service registry
            serviceRegistry.push(...(await res.json()));
        } catch { 
            /* port unreachable */ 
        }
    }

    // After discovery, render the registry table and populate the dropdowns with available services
    renderRegistry();
    populateDropdowns();
}

// Renders the service registry table in the dashboard 
function renderRegistry() {

    // Get the table body element and clear its current contents
    const tbody = document.getElementById('service-registry-body');
    tbody.innerHTML = "";

    // If no services are discovered, show a placeholder row prompting the user to connect
    if (serviceRegistry.length === 0) {
        tbody.innerHTML = `<tr><td colspan="4" class="empty-row">Connect the device to discover services...</td></tr>`;
        return;
    }

    // For each discovered service, create a table row with its details and append it to the table body
    for (const svc of serviceRegistry) {

        // Format the parameters for display, showing "any" if no specific range is defined
        const paramsDisplay = svc.params.length === 0
            ? "-"
            : svc.params.map(p => `${p} (${PARAM_RANGES[p] ?? "any"})`).join(", ");
        const tr = document.createElement('tr');

        // Set the inner HTML of the row to display the RPi ID, service name, number of parameters, and parameter details
        tr.innerHTML = `<td>${svc.rpi_id}</td><td>${svc.service}</td><td>${svc.num_params}</td><td>${paramsDisplay}</td>`;
        tbody.appendChild(tr);
    }
}

// Populates the service selection dropdowns based on the discovered services, filtering for actuators in the second dropdown
function populateDropdowns() {

    // Get the dropdown elements and store their current selections to preserve them after repopulating
    const selA = document.getElementById('select-a');
    const selB = document.getElementById('select-b');
    const prevA = selA.value;
    const prevB = selB.value;

    // Set the first option of both dropdowns to a default prompt
    selA.innerHTML = `<option value="">Select a service...</option>`;
    selB.innerHTML = `<option value="">Select a service...</option>`;

    // Populate the first dropdown with all discovered services and the second dropdown with only actuator services based on their RPi ID
    for (const svc of serviceRegistry) {
        selA.appendChild(new Option(svc.service, svc.service));
        if (ACTUATOR_RPIS.includes(svc.rpi_id))
            selB.appendChild(new Option(svc.service, svc.service));
    }

    // After repopulating, restore the previous selections if they still exist in the new options
    if (prevA) 
        selA.value = prevA;
    if (prevB) 
        selB.value = prevB;

    // After repopulating the dropdowns, trigger the change handlers to update the parameter input sections accordingly
    onServiceAChange();
    onServiceBChange();
}

// Renders the parameter input fields for a given service in the specified container, showing the expected value ranges
function renderParamInputs(containerId, serviceName) {

    // Get the container element for the parameter inputs and clear its current contents
    const container = document.getElementById(containerId);
    container.innerHTML = "";

    // Find the service in the registry to determine which parameters it requires
    const svc = serviceRegistry.find(s => s.service === serviceName);
    if (!svc || svc.num_params === 0) 
        return;

    // For each parameter required by the selected service, create a label and input field, showing the expected value range in the label and placeholder
    for (const param of svc.params) {
        const range = PARAM_RANGES[param] ?? "any";
        const label = document.createElement('label');
        label.innerText = `${param}  (${range})`;
        const input = document.createElement('input');
        input.type = "number";
        input.id = `param-${containerId}-${param}`;
        input.value = 0;
        input.placeholder = `${param} (${range})`;
        container.appendChild(label);
        container.appendChild(input);
    }
}

// Get the parameter values from the input fields for a given service and return them as an object, using the service registry to determine which parameters to look for
function getParamValues(containerId, serviceName) {
    
    // Find the service in the registry to determine which parameters it requires
    const svc = serviceRegistry.find(s => s.service === serviceName);
    if (!svc || svc.num_params === 0) 
        return {};
    const out = {};
   
    // For each parameter required by the service, get the corresponding input field value, parse it as an integer and add it to the output object, defaulting to 0 if the input is invalid or missing
    for (const p of svc.params) {
        const el = document.getElementById(`param-${containerId}-${p}`);
        out[p] = el ? (parseInt(el.value) || 0) : 0;
    }
    return out;
}

// Functions to handle changes in the first service selection dropdown
function onServiceAChange() { 
    
    // Render the parameter input fields for the selected service in dropdown A and update the state of the "Add Relation" button 
    renderParamInputs('params-a', document.getElementById('select-a').value); 
    
    // After updating the parameter inputs for service A, also update the state of the "Add Relation"
    updateAddButton(); 
}

// Function to handle changes in the second service selection dropdown
function onServiceBChange() { 
    
    // Render the parameter input fields for the selected service in dropdown B and update the state of the "Add Relation" button
    renderParamInputs('params-b', document.getElementById('select-b').value); 
    
    // After updating the parameter inputs for service B, also update the state of the "Add Relation" button
    updateAddButton(); 
}

// Function to handle changes in the relation type selection (condition vs order) and show/hide the threshold input accordingly
function onRelationChange() {
    const rel = document.querySelector('input[name="relation"]:checked').value;
    document.getElementById('condition-extra').style.display = rel === 'condition' ? 'flex' : 'none';
}

// Function to update the enabled/disabled state of the "Add Relation" button based on whether both services are selected and a connection to the RPi is established
function updateAddButton() {
    const a = document.getElementById('select-a').value;
    const b = document.getElementById('select-b').value;
    document.getElementById('btn-add').disabled = !(isConnected && a && b);
}

// Function to add a new relation to the queue
function addRelation() {
    
    // Get the selected services, relation type, threshold value and parameter values from the input fields and dropdowns
    const nameA = document.getElementById('select-a').value;
    const nameB = document.getElementById('select-b').value;
    const relation = document.querySelector('input[name="relation"]:checked').value;
    const threshold = parseInt(document.getElementById('threshold-value').value);
    if (!nameA || !nameB) 
        return;

    // Add the new relation to the global relation queue with all the necessary details for execution
    relationQueue.push({
        nameA, paramsA: getParamValues('params-a', nameA),
        relation, threshold,
        nameB, paramsB: getParamValues('params-b', nameB)
    });

    // Render the relation list to show the updated queue and enable the "Run" button
    renderRelationList();
    document.getElementById('btn-run').disabled = false;
}

// Function to remove a relation from the queue 
function removeRelation(i) {
    relationQueue.splice(i, 1);
    renderRelationList();
    if (relationQueue.length === 0) 
        document.getElementById('btn-run').disabled = true;
}

// Function to clear all relations from the queue
function clearRelations() {
    relationQueue = [];
    renderRelationList();
    document.getElementById('btn-run').disabled = true;
}

// Function to render the list of defined relations, showing their details and providing options to remove them
function renderRelationList() {

    // Get the container and list elements for the relation list
    const wrap = document.getElementById('relation-list-wrap');
    const ol = document.getElementById('relation-list');
    ol.innerHTML = "";

    // If there are no relations in the queue, hide the relation list section and return early
    if (relationQueue.length === 0) { 
        wrap.style.display = 'none'; return; 
    }

    wrap.style.display = 'block';

    // For each relation in the queue
    relationQueue.forEach((rel, i) => {

        // Format the parameters for display in the relation description
        const pA = Object.entries(rel.paramsA).map(([k,v]) => `${k}=${v}`).join(', ');
        const pB = Object.entries(rel.paramsB).map(([k,v]) => `${k}=${v}`).join(', ');
        const aStr = pA ? ` (${pA})` : '';
        const bStr = pB ? ` (${pB})` : '';

        // Create a human-readable description of the relation based on its type (condition vs order) and the involved services and parameters
        const description = rel.relation === 'condition'
            ? `<strong>${rel.nameA}</strong>${aStr} → if output ≤ <strong>${rel.threshold}</strong> → <strong>${rel.nameB}</strong>${bStr}`
            : `<strong>${rel.nameA}</strong>${aStr} → then → <strong>${rel.nameB}</strong>${bStr}`;

        // Determine the badge class and text based on the relation type to visually differentiate conditions from orders in the list
        const badgeClass = rel.relation === 'condition' ? 'badge-condition' : 'badge-order';
        const badgeText  = rel.relation === 'condition' ? 'Condition' : 'Order';

        // Create a list item element for the relation, setting its inner HTML to include the description, badge and a remove button, then append it to the ordered list
        const li = document.createElement('li');
        li.className = 'relation-item';
        li.innerHTML = `
            <span class="relation-item-text">${i + 1}. ${description}</span>
            <span class="relation-item-badge ${badgeClass}">${badgeText}</span>
            <button class="btn-remove-relation" onclick="removeRelation(${i})" title="Remove">✕</button>
        `;
        ol.appendChild(li);
    });
}

// Executes a service in A by either fetching the moisture value for the ReadMoisture service or sending a command for actuators
async function executeServiceA(nameA, paramsA) {

    // Find the service in the registry to determine how to execute it
    const svc = serviceRegistry.find(s => s.service === nameA);
    
    if (!svc) 
        return null;
    
    // If the service is ReadMoisture from RPi-1
    if (svc.rpi_id === "RPi-1" && nameA === "ReadMoisture") {

        // Fetch the raw moisture value
        const raw = await fetchRawMoisture();
        
        if (raw === null) 
            return null;
        
        // Calculate the moisture percentage based on the raw value and the current calibration
        const pct = calculatePercentage(raw);

        // Log the raw and percentage values to the run log for debugging and visibility during execution
        log(`ReadMoisture → raw=${raw}, moisture=${pct}%`, 'log-info');
        return pct;
    }
    const ok = await executeActuator(svc, paramsA);
    return ok ? 1 : null;
}

// Executes an actuator service by sending the appropriate command to the RPi
async function executeActuator(svc, params) {

    // Find the corresponding endpoint for the actuator service using the endpoint mapping
    const endpoint = ENDPOINT_MAP[svc.service];

    // If no endpoint is defined for the service, log an error and return false to indicate failure
    if (!endpoint) { 
        log(`Unknown actuator: ${svc.service}`, 'log-err'); 
        return false; 
    }
    
    // Log the command being sent to the actuator for visibility in the run log
    log(`→ ${svc.service}(${JSON.stringify(params)})`, 'log-ok');
    
    // Send the command to the RPi and await the response to determine if it was successful
    const ok = await sendCommand(8081, endpoint, params);
    
    // If the command failed, log an error message to the run log
    if (!ok) 
        log(`${svc.service} failed`, 'log-err');
    
    return ok;
}

// Executes a single relation by first executing the service in A, checking the condition if applicable
// and then executing the service in B if the condition is met or if it's an order relation, logging each step of the process
async function executeRelation(rel) {

    // Find the service for B in the registry to prepare for execution after A
    const svcB = serviceRegistry.find(s => s.service === rel.nameB);
    const outA = await executeServiceA(rel.nameA, rel.paramsA);
    
    if (outA === null) { 
        log(`${rel.nameA} failed - skipping`, 'log-err'); 
        return; 
    }

    // If the relation is a condition
    if (rel.relation === 'condition') {

        // Check if the output from service A meets the condition defined by the threshold
        const met = outA <= rel.threshold;

        // Log the result of the condition check to the run log, indicating whether the condition was met or not
        log(`Condition: ${outA} ≤ ${rel.threshold}? → ${met ? 'YES' : 'NO, skipped'}`, met ? 'log-ok' : 'log-warn');
        
        // If the condition is met, execute the service in B; otherwise, skip it
        if (met) 
            await executeActuator(svcB, rel.paramsB);
    } else {

        // Otherwise, if it's an order relation
        log(`Order: A done → running ${rel.nameB}`, 'log-info');

        // Execute the service in B and log the result in the run log
        await executeActuator(svcB, rel.paramsB);
    }
}

// Executes all relations in the queue sequentially, logging the progress and results in the run log section
async function runApplication() {
    
    // If not connected or no relations are defined, do nothing
    if (!isConnected || relationQueue.length === 0) 
        return;
    document.getElementById('btn-run').disabled = true;

    // Show the run log section and initialize it with a starting message
    const logBox = document.getElementById('run-log');
    logBox.style.display = 'block';
    logBox.innerHTML = "";
    log(`Running ${relationQueue.length} relation(s)...`, 'log-info');

    // Execute each relation in the queue sequentially, awaiting their completion before moving to the next one
    for (let i = 0; i < relationQueue.length; i++) {
        log(`- Relation ${i + 1} -`, 'log-info');
        await executeRelation(relationQueue[i]);
    }

    // After all relations have been executed, log a completion message and re-enable the run button
    log('All relations executed.', 'log-ok');
    document.getElementById('btn-run').disabled = false;
}

// Function to log messages to the run log section
function log(msg, cls = '') {
    const box = document.getElementById('run-log');
    const ts  = new Date().toLocaleTimeString();
    box.innerHTML += `<div class="${cls}">[${ts}] ${msg}</div>`;
    box.scrollTop = box.scrollHeight;
}