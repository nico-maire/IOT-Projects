# Lab 3: MQTT Metronome

**Group:** IoTalianos (Daniele Grazia, Luigi Lauriola, Nicolas Maire Bravo)  
**Course:** Programming the Internet of Things - A.Y. 2025/2026

## Project overview

This project is the migration of our physical metronome from Lab 2. We've transitioned from a synchronous RESTful architecture to an asynchronous **Publish/Subscribe (MQTT)** model.
By utilizing the **Mosquitto** broker and **WebSockets**, our Raspberry Pi-based metronome now pushes real-time state updates to a Web Dashboard instantly, eliminating the need for inefficient HTTP polling.

## MQTT topic architecture

To avoid conflicts on the broker, all our topics are isolated under the `metronome/iotalianos/` prefix. We strictly use JSON payloads for interoperability.

### State topics: published by device
These topics are published with **QoS 1** and the **Retained** flag enabled to ensure the dashboard always receives the latest state upon connection.

| Topic | Payload Example | Description |
|---|---|---|
| `.../state/bpm` | `{"bpm": 120, "source": "local"}` | Current BPM and its origin (`local` = physical button, `remote` = dashboard command) |
| `.../state/min` | `{"value": 60}` | Minimum recorded BPM |
| `.../state/max` | `{"value": 180}` | Maximum recorded BPM |
| `.../state/mode` | `{"mode": "playing"}` | Current device mode (`playing` or `learning`) |
| `.../status` | `{"status": "online"}` | Device presence — also used as LWT topic (publishes `{"status": "offline"}` on unexpected disconnect) |

### Event topics: published by device
These topics are published with **QoS 1** and **Retained disabled** — they represent transient, real-time events.

| Topic | Payload Example | Description |
|---|---|---|
| `.../event/beat` | `{"timestamp": "2026-04-11T10:00:00Z", "bpm": 120}` | Fired on every beat tick in play mode |

### Command topics: subscribed by device
The web dashboard sends commands to these topics to control the physical device remotely.

| Topic | Payload Example | Description |
|---|---|---|
| `.../cmd/set_bpm` | `{"bpm": 100}` | Forces a new BPM remotely |
| `.../cmd/set_mode` | `{"mode": "learn"}` | Switches mode remotely (`learn` or `play`) |
| `.../cmd/reset_min` | `{"reset": true}` | Resets the minimum BPM tracking |
| `.../cmd/reset_max` | `{"reset": true}` | Resets the maximum BPM tracking |

*(Note: `...` stands for `metronome/iotalianos`)*

## Hardware setup: Raspberry Pi GPIO

The metronome is wired using the following GPIO pins (BCM numbering) driven by the `pigpio` library:

- **Outputs:**
  - **Red LED (GPIO 26):** Active during a tap in "learn" mode.
  - **Green LED (GPIO 20):** Blinks on each beat in "play" mode.
  - **Buzzer (GPIO 4):** Beeps on each beat or tap.
- **Inputs (Active High):**
  - **Mode Button (GPIO 18):** Toggles between "learn" and "play" modes.
  - **Tap Button (GPIO 23):** Records beat timestamps in "learn" mode.

## System Setup & Broker Configuration

### 1. Install dependencies
Run the following commands on your Raspberry Pi:
```bash
sudo apt update
sudo apt install mosquitto mosquitto-clients libmosquitto-dev cmake -y
```

### 2. Configure Mosquitto
By default, Mosquitto does not support WebSockets. We must configure it to listen for both raw MQTT (port 1883) and WebSockets (port 9001).

Create a new configuration file:
```bash
sudo nano /etc/mosquitto/conf.d/lab3.conf
```

Add the following lines to enable anonymous access and both listeners:
```conf
allow_anonymous true

# Default MQTT Listener
listener 1883

# WebSockets Listener
listener 9001
protocol websockets
```

Restart the broker to apply changes:
```bash
sudo systemctl restart mosquitto
```

## Build & Run

You MUST ensure the `pigpiod` daemon is running before starting the executable.

```bash
# 1. Start the pigpio daemon
sudo pigpiod

# 2. Build the project using CMake
cd device
mkdir build && cd build
cmake ..
make

# 3. Run the Metronome Client
./main
```

## Web dashboard

The remote dashboard is built with HTML/JS using the **Paho MQTT** library over WebSockets.

**Option 1 (simple):** Open `dashboard.html` directly in your browser (double-click or `File > Open`).

**Option 2 (via local web server):**  serve the dashboard via a local web server:
```bash
cd remote
python3 -m http.server 8000
```
Then open `http://localhost:8000/dashboard.html` in your browser.

1. In the **IP address** box, enter the local IP address of your Raspberry Pi (e.g., `192.168.1.74`).
2. Click **Connect**.
3. Upon successful connection:
   - The badge will turn **Connected**.
   - Current BPM, Min, Max and Mode will instantly sync thanks to MQTT retained messages.
   - Use the dashboard to set BPM, switch mode, and reset Min/Max remotely.
   - The **Set BPM** input is automatically disabled when the device is in **learn mode**.