import os
import glob
import json
import socket
import struct
import threading
from flask import Flask
from flask_socketio import SocketIO

# Multicast configuration (IP and PORT in Atlas VSS from IoT_DDL)
MULTICAST_GROUP = '232.1.1.1'
MULTICAST_PORT = 1235

# App storage
_SERVER_DIR = os.path.dirname(os.path.abspath(__file__))    # absolute dir of this script
APPS_DIR = os.path.join(_SERVER_DIR, 'saved_apps')          # directory where .iot apps are saved
os.makedirs(APPS_DIR, exist_ok = True)                      # create the directory if it does not exist

# Flask and SocketIO 
app = Flask(__name__, static_folder='../frontend', static_url_path='')    # serve frontend from ../frontend
socketio = SocketIO(app, cors_allowed_origins='*')                        # allow all origins for local dev

# HTTP route to serve the main page 
@app.route('/')
def index():
    
    # Serve the main HTML page for the IDE
    return app.send_static_file('index.html')

# Atlas TCP helper: send a service call JSON via TCP on port 6668 and return the response
def atlas_tcp_call(thing_id, space_id, service_name, service_inputs, timeout=5.0):

    # Build the Atlas TCP request payload as a JSON-encoded byte string
    payload = json.dumps({
        'Tweet Type':     'Service call',
        'Thing ID':       thing_id,
        'Space ID':       space_id,
        'Service Name':   service_name,
        'Service Inputs': service_inputs,
    }).encode('utf-8')

    # Open a TCP socket, connect to Atlas middleware, send the payload and wait for the response
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)                           # create a TCP socket
        s.settimeout(timeout)                                                           # abort if Atlas does not respond in time
        s.connect(('127.0.0.1', 6668))                                                  # connect to Atlas middleware port
        s.sendall(payload)                                                              # send JSON payload
        response = s.recv(4096).decode('utf-8').strip()                                 # read Atlas response
        s.close()                                                                       # close the socket after receiving response

        print(f'[+] Atlas {service_name}{service_inputs} → "{response}"')
        return response
    except Exception as e:
        print(f'[!] TCP error calling {service_name}: {e}')
        return None 

# Execution: runs the execution plan sent by the frontend
def run_execution_plan(plan):

    # Flag: skip the immediately following action step
    skip_next = False 

    # Iterate through the execution plan steps in order
    for i, step in enumerate(plan):

        # Get the step type: 'sensor_condition' or 'action'
        stype = step.get('type')  # retrieve step type: 

        # 1. SENSOR CONDITION STEP
        if stype == 'sensor_condition':
            skip_next = False 
            name      = step['serviceName']        # Atlas service name)
            thing_id  = step['thingId']            # Atlas Thing ID owning this service
            space_id  = step['spaceId']            # Smart Space ID containing the thing
            op        = step['operator']           # comparison operator: '>', '<', or '=='
            threshold = step['rawThreshold']       # threshold already converted to raw ADC units by frontend

            print(f'[*] SENSOR  {name}(): reading value from Atlas...')

            # Call Atlas with no input arguments according to IoT-DDL specifiation and expect a raw integer value in the response
            raw_response = atlas_tcp_call(thing_id, space_id, name, '()')

            # If Atlas did not respond; skip the dependent action to avoid partial execution
            if raw_response is None:
                print(f'[!] No response for {name}: skipping dependent step')
                skip_next = True
                continue

            # Otherwise, Atlas wraps the sensor result inside a JSON envelope with key 'Service Result' so we need to parse it out
            try:
                reply_json = json.loads(raw_response)
                raw_value  = int(str(reply_json['Service Result']).strip())  # extract and cast to int
                print(f'[*] Service Result: {raw_value}')
            except (json.JSONDecodeError, KeyError, ValueError) as e:
                print(f'[!] Cannot parse Atlas response ({e}) - raw: "{raw_response}": skipping')
                skip_next = True
                continue

            # Evaluate the condition using the appropriate operator
            human = step.get('humanThreshold', threshold)   # human-readable threshold for logging
            unit  = step.get('unit', '')                    # unit string for display (e.g. '°C', '%')

            if op == 'range':
                # Range condition: threshold is rawMin (inclusive), rawThresholdMax is rawMax (exclusive)
                threshold_max = step.get('rawThresholdMax', threshold)
                condition_met = threshold <= raw_value < threshold_max
                display_unit  = ''
                print(f'[*] Condition: {threshold} <= raw={raw_value} < {threshold_max}  '
                      f'(range: {human}) → {"MET" if condition_met else "NOT MET"}')
            elif op == '>':
                condition_met = raw_value > threshold
                display_unit  = unit
                print(f'[*] Condition: raw={raw_value} > raw={threshold}  '
                      f'(human: {human}{display_unit}) → {"MET" if condition_met else "NOT MET"}')
            elif op == '<':
                condition_met = raw_value < threshold
                display_unit  = unit
                print(f'[*] Condition: raw={raw_value} < raw={threshold}  '
                      f'(human: {human}{display_unit}) → {"MET" if condition_met else "NOT MET"}')
            elif op == '==':
                condition_met = raw_value == threshold
                display_unit  = unit
                print(f'[*] Condition: raw={raw_value} == raw={threshold}  '
                      f'(human: {human}{display_unit}) → {"MET" if condition_met else "NOT MET"}')
            else:
                condition_met = False
                display_unit  = unit
                print(f'[!] Unknown operator "{op}": condition NOT MET')

            # Emit sensor reading event to all connected web clients via Socket.IO
            socketio.emit('sensor_reading', {
                'service':    name,
                'rawValue':   raw_value,
                'operator':   op,
                'threshold':  threshold,
                'human':      human,
                'unit':       unit,
                'conditionMet': condition_met,
            })

            if not condition_met:
                skip_next = True   

        # 2. ACTION STEP
        elif stype == 'action':
            name = step['serviceName']      # Atlas actuator service name
            thing_id = step['thingId']      # Atlas Thing ID owning this actuator
            space_id = step['spaceId']      # Smart Space ID
            value = step['value']           # integer argument for the actuator

            if skip_next:
                # A preceding sensor condition was not met; skip this action
                print(f'[~] Skipping action {name}({value}): condition not met')
                skip_next = False
                continue
            
            # Otherwise, execute the action by calling Atlas with the specified value and reset flag after a successful action
            print(f'[*] ACTION  {name}({value})')
            atlas_tcp_call(thing_id, space_id, name, f'({value})')  
            skip_next = False  

        else:
            print(f'[!] Unknown step type "{stype}": ignored')


# Multicast listener thread: listens for Atlas tweets and forwards them to web clients via Socket.IO
def atlas_multicast_listener():
    
    # Create a UDP socket for receiving multicast packets from Atlas things
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)

    # Allow multiple processes to bind to the same port 
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)

    # Bind to the multicast port on all interfaces
    sock.bind(('', MULTICAST_PORT))    

    # Join the multicast group to receive packets sent to the group address
    mreq = struct.pack('4s4s',
                       socket.inet_aton(MULTICAST_GROUP),
                       socket.inet_aton('0.0.0.0'))
    sock.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, mreq) 
    print(f'[*] Listening on {MULTICAST_GROUP}:{MULTICAST_PORT}...')

    # Continuously receive packets from Atlas, decode and parse them and forward valid tweets to web clients
    while True:
        try:
            # Receive a single Atlas tweet
            data, _ = sock.recvfrom(10240)

            # Decode the received bytes to a UTF-8 string
            text = data.decode('utf-8')     
            try:

                # Parse the bytes into a JSON
                payload = json.loads(text)    
                #print(f'[DEBUG] TWEET: {payload}')

                # Forward the parsed tweet to all connected web clients via Socket.IO
                socketio.emit('new_atlas_tweet', payload)  
            except json.JSONDecodeError:
                pass            # silently discard non-JSON packets (keep-alive pings, etc.)
        except Exception as e:
            print(f'[!] UDP thread error: {e}')  # log but keep the thread alive


# Socket.IO handlers: handle client connections and events for deploying apps, stopping apps and managing saved app files
@socketio.on('connect')
def handle_connect():
    print('[+] New web client connected.')

# Receives the execution plan from the frontend and runs it in a background thread so the Socket.IO event loop is not blocked
@socketio.on('deploy_atlas_app')
def handle_deploy_app(plan):

    print(f'[*] Received execution plan with {len(plan)} step(s)')
    
    # Run in a daemon thread so it does not block the Socket.IO event loop
    t = threading.Thread(target=run_execution_plan, args=(plan,), daemon=True)
    t.start()

# Handler for stopping the app: sends safe-stop commands to Atlas to turn off all actuators (for testing purposes)
@socketio.on('stop_atlas_app')
def handle_stop_app():
    
    print('[*] Sending Stop commands…')
    
    # Hardcoded safe-stop calls: turn off all actuators for this specific deployment (for testing purposes, ideally this should be more dynamic
    STOP_CALLS = [
        ('SoilMoistureMonitor', 'MySmartSpace_IoTalianos', 'setPump',    '(0)'),
        ('SoilMoistureMonitor', 'MySmartSpace_IoTalianos', 'setBuzzer',  '(0)'),
        ('SoilMoistureMonitor', 'MySmartSpace_IoTalianos', 'setLED',     '(0)'),
    ]

    # Send off-commands for each actuator in the STOP_CALLS list
    for thing_id, space_id, service, inputs in STOP_CALLS:
        atlas_tcp_call(thing_id, space_id, service, inputs)

# Handlers for saving, listing, loading and deleting app files in the server's apps directory
@socketio.on('save_app_file')
def handle_save_app(data):

    # Sanitize the filename by taking only the base name and enforcing .iot extension
    name = os.path.basename(data.get('name', 'my_app'))   
    
    # Extract the app data to be saved, which should be the Drawflow export JSON with an optional _meta field as sent by the frontend
    app_data = data.get('data', {})                            
    
    # Enforce .iot extension and resolve the absolute file path inside the apps directory to prevent directory traversal attacks
    if not name.endswith('.iot'):
        name += '.iot'                                         
    filepath = os.path.join(APPS_DIR, name)                   
    
    # Write the app data to the file path as JSON and emit an acknowledgment back to the client
    try:
        with open(filepath, 'w') as f:
            json.dump(app_data, f, indent=2)                 
        print(f'[+] Saved: {filepath}')

        # Emit a success acknowledgment back to the client with the saved filename 
        socketio.emit('save_app_ack', {'ok': True, 'filename': name})   
    except Exception as e:
        print(f'[!] Save error: {e}')

        # Emit an error acknowledgment back to the client with the error message
        socketio.emit('save_app_ack', {'ok': False, 'error': str(e)}) 

# Handler for listing saved app files: lists all .iot files in the apps directory and sends the list to the client
@socketio.on('get_saved_apps')
def handle_get_saved_apps():
    
    # List all .iot files in the apps directory, sorted alphabetically
    files = sorted(os.path.basename(f)
                   for f in glob.glob(os.path.join(APPS_DIR, '*.iot')))

    # Send the list to all connected clients            
    socketio.emit('saved_apps_list', files)  

# Handler for loading an app file: reads the specified .iot file from disk, parses it as JSON and sends the data back to the client
@socketio.on('load_app_file')
def handle_load_app(filename):

    # Remove any any path prefix and resolve full path inside apps dir
    filename = os.path.basename(filename)            
    filepath = os.path.join(APPS_DIR, filename)    

    # Try to read and parse the specified file; if successful, emit the app data back to the client
    try:
        with open(filepath, 'r') as f:
            # Parse the saved Drawflow JSON
            app_data = json.load(f)   

        # Emit the loaded app data back to the client with the filename        
        socketio.emit('app_file_loaded', {'filename': filename, 'data': app_data}) 
        print(f'[+] Loaded: {filepath}')
    except Exception as e:
        print(f'[!] Load error for {filename}: {e}')

        # Emit an error message back to the client if loading failed
        socketio.emit('app_load_error', {'filename': filename, 'error': str(e)}) 

# Handler for deleting an app file: deletes the specified .iot file from disk and refreshes the saved apps list for all clients
@socketio.on('delete_app_file')
def handle_delete_app(filename):

    # Remove any any path prefix and resolve full path inside apps dir
    filename = os.path.basename(filename)            
    filepath = os.path.join(APPS_DIR, filename)    

    # Try to delete the specified file; if successful, refresh the saved apps list for all clients
    try:
        # Delete the .iot file from disk
        os.remove(filepath)                         
        print(f'[+] Deleted: {filepath}')

        # Refresh the saved apps list for all clients
        handle_get_saved_apps()                      
    except FileNotFoundError:
        print(f'[!] Delete: not found: {filepath}')
    except Exception as e:
        print(f'[!] Delete error: {e}')


# Entry point: start the multicast listener thread and run the Flask-SocketIO server
if __name__ == '__main__':
    
    # Start the multicast listener as a background daemon thread
    udp_thread = threading.Thread(target = atlas_multicast_listener, daemon=True)
    udp_thread.start()
    print('[*] Atlas IoT IDE server → http://localhost:5000')
    
    # Run Flask-SocketIO; disable reloader to avoid spawning a second multicast thread
    socketio.run(app, host = '0.0.0.0', port = 5000, debug = False, use_reloader = False)