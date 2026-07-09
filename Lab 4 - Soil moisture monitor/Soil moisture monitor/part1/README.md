# Lab 4: Build microservices for your Smart Space

**Group:** IoTalianos (Daniele Grazia, Luigi Lauriola, Nicolas Maire Bravo)  
**Course:** Programming the Internet of Things - A.Y. 2025/2026

## Project overview

This project implements a smart plant watering system across two Raspberry Pi platforms. RPi-1 reads soil moisture via a capacitive sensor (ADS1115 ADC), while RPi-2 drives an RGB LED, a buzzer and a servo-controlled pump valve. Both platforms expose their capabilities as RESTful microservices, which the Edge device (laptop) discovers at runtime and composes into IoT applications through a graphical IDE.

Two web interfaces are provided:an **IoT App Composer** where the user freely composes applications by combining services through condition-based or order-based relationships and an **Automatic Dashboard** that implements a hardcoded monitoring and irrigation loop (used as a testing baseline).

## Project structure

```
device/
├── RPi-1_sensor.cpp        
└── RPi-2_actuators.cpp     

remote/
├── automatic dashboard/
│   ├── dashboard.html
│   ├── app.js
│   └── style.css
└── ide/
    ├── dashboard.html
    ├── app.js
    ├── ide.js
    └── style.css
```

## Hardware setup

### RPi-1 – Sensor

Enable I2C:
```bash
sudo raspi-config
# → Interface Options → I2C → Yes
```

| Interface / Pin | Component | Role |
|---|---|---|
| I2C SDA (GPIO 2) | ADS1115 ADC | I2C data line |
| I2C SCL (GPIO 3) | ADS1115 ADC | I2C clock line |
| ADS1115 Channel A0 | Capacitive moisture sensor | Reads raw analog soil moisture value |

### RPi-2 – Actuators

| GPIO (BCM) | Component | Role |
|---|---|---|
| GPIO 17 | RGB LED – Red channel | Moisture level indicator |
| GPIO 27 | RGB LED – Green channel | Moisture level indicator |
| GPIO 22 | RGB LED – Blue channel | Irrigation in progress indicator |
| GPIO 5  | Passive buzzer | Audio alert on critical moisture level |
| GPIO 24 | Servo motor (pump valve) | Opens/closes the water pump valve |

## Install dependencies

Run the following on each Raspberry Pi:
```bash
sudo apt update

# WiringPi (GPIO + ADS1115 + softPwm)
sudo apt install wiringpi -y

# nlohmann/json (header-only)
sudo apt install nlohmann-json3-dev -y

# cpp-httplib (header-only)
sudo apt install libcpp-httplib-dev -y
```

## Build & Run

### RPi-1: Sensor server

```bash
# Compile
g++ -o sensor RPi-1_sensor.cpp -lwiringPi -lpthread

# Run
sudo ./sensor
# → Listening on http://0.0.0.0:8080
```

### RPi-2: Actuator server

```bash
# Compile
g++ -o actuator RPi-2_actuators.cpp -lwiringPi -lpthread

# Run
sudo ./actuator
# → Listening on http://0.0.0.0:8081
```

## REST API reference

### RPi-1 (port 8080)

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/services` | Returns service manifest (used by Edge for discovery) |
| GET | `/moisture` | Returns raw ADC value: `{"raw": <value>}` |

### RPi-2 (port 8081)

| Method | Endpoint | Body | Description |
|--------|----------|------|-------------|
| GET | `/services` | – | Returns service manifest |
| POST | `/led` | `{"r": 0-255, "g": 0-255, "b": 0-255}` | Sets RGB LED color |
| POST | `/buzzer` | `{"state": 0\|1}` | Turns buzzer on/off |
| POST | `/pump` | `{"position": 0\|1}` | Opens/closes pump valve |

## Web dashboards

Both dashboards are plain HTML/JS files.

**Option 1 (simple):** Open `dashboard.html` directly in your browser.

**Option 2 (via local web server):**
```bash
cd remote
python3 -m http.server 8000
# then open http://localhost:8000/automatic dashboard/dashboard.html
# or   open http://localhost:8000/ide/dashboard.html
```
### IoT App composer (IDE)
1. Enter the RPi IP address and click **Connect**:services are discovered automatically
2. Select **Service A**, choose a **relationship type** and **Service B** in the composer panels
3. Click **Add Relation** to queue it
4. Click **Run Application** to execute:results appear in the run log

### Automatic dashboard (for testing and completeness)
1. Enter the RPi IP address and click **Connect**
2. Calibrate the sensor: place it in air → **Set Dry**, place it in water → **Set Wet**
3. Adjust thresholds and irrigation settings as needed



