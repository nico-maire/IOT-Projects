import socket
import json
import time
import random
import signal
import sys

# Configuration: IP, port, identifiers for space and thing of the Atlas middleware
RPI_IP = "192.168.1.76"
PORT = 6668
SPACE_ID = "MySmartSpace_IoTalianos"
THING_ID = "SoilMoistureMonitor"

# Thresholds for moisture levels (in %)
THRESHOLD_OPTIMAL = 60   # above this is good (green)
THRESHOLD_CRITICAL = 30  # below this is critical (red), between critical and optimal is warning (yellow)
CRITICAL_DELAY = 5       # seconds before starting irrigation
IRRIGATION_DURATION = random.randint(5, 10)  # seconds of simulated watering

# LED colors mapping
LED_OFF = 0
LED_RED = 1
LED_YELLOW = 2
LED_GREEN = 3
LED_BLUE = 4

# Function to communicate with Atlas middleware via TCP socket
def call_atlas_service(service_name, service_inputs):

    # Defining the payload according to the expected format for service calls
    payload = {
        "Tweet Type": "Service call",
        "Thing ID": THING_ID,
        "Space ID": SPACE_ID,
        "Service Name": service_name,
        "Service Inputs": service_inputs
    }
    try:
        # Establish a TCP connection to the Atlas middleware and send the service call payload
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.settimeout(5.0)
        sock.connect((RPI_IP, PORT))
        sock.sendall(json.dumps(payload).encode('utf-8'))
        response = sock.recv(1024).decode('utf-8')
        sock.close()
        return json.loads(response)
    except Exception as e:
        print(f"[ERROR] Communication failed: {e}")
        return None

# Function to read raw moisture value from the sensor via Atlas service call
def read_moisture_raw():
    
    res = call_atlas_service("ReadMoisture", "()")
    if res:
        return int(res.get("Service Result", 0))
    return None

# Function to convert raw sensor value to percentage based on calibration values
def to_percent(raw, dry, wet):
    
    if dry == wet:
        return 0
    pct = (raw - dry) / (wet - dry) * 100
    return max(0, min(100, int(pct)))

# Functions to set LED color
def set_led(color):
    call_atlas_service("setLED", f"({color})")

# Function to set buzzer state
def set_buzzer(state):
    call_atlas_service("setBuzzer", f"({state})")

# Function to set pump state
def set_pump(position):
    call_atlas_service("setPump", f"({position})")

# Function to perform calibration with dry and wet measurements
def calibrate():
    
    print("\n--- CALIBRATION ---")
    
    # Step 1: measure dry condition (sensor in air)
    print("Step 1: hold the sensor in the AIR (dry condition)")
    input("Press ENTER when ready...")
    dry = read_moisture_raw()
    print(f"-> Dry value recorded: {dry}")

    # Step 2: measure wet condition (sensor in water)
    print("\nStep 2: dip the sensor in WATER (wet condition)")
    input("Press ENTER when ready...")
    wet = read_moisture_raw()
    print(f"-> Wet value recorded: {wet}")

    # Calibration results
    print(f"\nCalibration completed: Dry={dry} | Wet={wet}")
    return dry, wet

# Function to manage shutdown on signals (e.g., CTRL+C)
def shutdown(sig=None, frame=None):
    
    print("\n[SHUTDOWN] Turning off all devices...")
    set_led(LED_OFF)
    set_buzzer(0)
    set_pump(0)
    print("[SHUTDOWN] Shutdown completed. Exiting")
    sys.exit(0)

# MAIN FUNCTION
def main():

    print("\n==== SOIL MOISTURE MONITORING DEMO APP ====")
    
    # Set up signal handlers for shutdown
    signal.signal(signal.SIGINT, shutdown)  
    signal.signal(signal.SIGTERM, shutdown) 
    
    # Perform calibration to get dry and wet values
    dry, wet = calibrate()

    # Start monitoring loop
    print("\n--- SOIL MOISTURE MONITORING STARTED ---")

    # Initial state: green LED, buzzer and pump off
    set_led(LED_GREEN)
    set_buzzer(0)
    set_pump(0)

    while True:

        # Read moisture
        raw = read_moisture_raw()
        if raw is None:
            print("[WARNING] Could not read sensor, retrying...")
            time.sleep(1)
            continue

        # Convert raw value to percentage
        pct = to_percent(raw, dry, wet)
        print(f"[MONITOR] Moisture: {pct}% (raw value={raw})")

        # 1. Above OPTIMAL: green LED, no buzzer
        if pct >= THRESHOLD_OPTIMAL:
            set_led(LED_GREEN)
            set_buzzer(0)
            print("[STATUS] Optimal!")
            time.sleep(1)

        # 2. Between CRITICAL and OPTIMAL: yellow LED, no buzzer
        elif pct >= THRESHOLD_CRITICAL:
            set_led(LED_YELLOW)
            set_buzzer(0)
            print("[STATUS] WARNING! Moisture dropping...")
            time.sleep(1)

        # 3. Below CRITICAL: red LED, buzzer on, wait then irrigate
        else:
            print(f"[STATUS] CRITICAL! Moisture is very low ({pct}%)! Waiting {CRITICAL_DELAY}s before irrigation...")
            set_led(LED_RED)
            set_buzzer(1)
            time.sleep(CRITICAL_DELAY)

            # Irrigation (simulated): set buzzer off, et pump on, blue LED, simulate moisture rising
            print("[IRRIGATION] Starting pump...")
            set_buzzer(0)
            set_led(LED_BLUE)
            set_pump(1)

            # Simulate moisture rising (with a progress bar)
            print(f"[IRRIGATION] Simulating moisture recovery...")
            for i in range(IRRIGATION_DURATION):
                simulated_pct = pct + int((100 - pct) * (i + 1) / IRRIGATION_DURATION)
                bar = "#" * (i + 1) + "-" * (IRRIGATION_DURATION - i - 1)
                print(f"\r[{bar}] {simulated_pct}%", end="", flush=True)
                time.sleep(1)
            print()  

            # Restoring state after simulated irrigation: set pump off, green LED, resume monitoring
            print("[RESTORE] Irrigation complete, closing pump")
            set_pump(0)
            set_led(LED_GREEN)
            print("[RESTORE] Resuming real sensor monitoring")
            time.sleep(1)

if __name__ == "__main__":
    main()
