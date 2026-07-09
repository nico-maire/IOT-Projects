# IoT - Internet of Things: Labs

Welcome to the official repository for the labs of the Programming the Internet of Things course (A.Y. 2025/2026). This repository contains the source code, reports, and implementation details of all practical projects developed during the course.

## Team: IoTalianos
All members contributed equally to the hardware development, software development, and the writing of the reports.
* **Daniele Grazia** - daniele.grazia2@studio.unibo.it
* **Luigi Lauriola** - luigi.lauriola2@studio.unibo.it
* **Nicolas Maire Bravo** - nicolas.mairebravo@studio.unibo.it

---

## Repository Structure

The repository is organized into folders, one for each lab. Inside each, you will find the source code and the corresponding PDF report.

### [Lab 1: Virtual Smart Space (VSS)](#)
The first project focuses on the initial setup of the Virtual Smart Space (VSS) IoT environment and basic hardware/software interaction tests.

* **Objectives:** OS installation on Raspberry Pi, Wi-Fi configuration, and enabling SSH and VNC for remote control.
* **Hardware Interaction:** * Direct RPi-breadboard connection: controlling an LED using a push button.
  * Using a GPIO extension board: implementing a *blinking effect* on an LED.
* **Technologies:** Python, `gpiozero` library..
* **Demo Video:** [Watch the video on YouTube](https://youtu.be/iOblaSw2kRk).

### [Lab 2: Metronome](#)
The second lab consists of creating a complete IoT metronome, combining physical hardware interaction with a remote REST API and a web-based control dashboard.

* **Features (Operating Modes):**
  * **Learn Mode:** The user sets the tempo (BPM) by tapping the *Tap button*. The system calculates the average interval and provides visual feedback (red LED) and audio feedback (1500 Hz buzzer)
  * **Play Mode:** The system outputs the learned or dashboard-set BPM, flashing the green LED and activating the buzzer (1000 Hz) on every beat.
* **Backend & API:** Written in C++. It uses `pigpiod` for precise hardware PWM management and `C++ REST SDK (cpprest)` to expose an HTTP listener on port 8080 (GET, PUT, DELETE, and OPTIONS methods).
* **Frontend (Dashboard):** A web interface (HTML, JS, CSS) that communicates with the APIs via the *Fetch API* to display and modify the current BPM, and monitor the minimum and maximum peaks].
* **Execution Note:** Requires the hardware daemon to be started beforehand using the `sudo pigpiod` command.

### [Lab 3: MQTT Metronome](#)
The third lab upgrades the physical metronome from Lab 2 by transitioning from a synchronous RESTful architecture to a fully asynchronous **Publish/Subscribe (MQTT)** model, allowing real-time telemetry and control.

* **Architecture & Broker:** Utilizes the **Mosquitto** broker configured with dual listeners (port 1883 for raw MQTT and port 9001 for WebSockets), strictly using structured JSON payloads isolated under a specific topic prefix (`metronome/iotalianos/`).
* **Backend (C++ Client):** Replaces the REST server with an MQTT client using the `libmosquitto` library in C++. It pushes state updates (current BPM, min/max metrics, device mode) using QoS 1 and Retained messages, and implements an LWT (Last Will and Testament) to monitor the device's online/offline status.
* **Frontend (Dashboard):** A responsive HTML/JS/CSS dashboard utilizing the **Paho MQTT** JavaScript library. It connects directly to the broker via WebSockets, eliminating the need for inefficient HTTP polling and providing instantaneous UI updates. Remote commands can be sent from the dashboard to override the physical device's BPM or reset the trackers.
* **Execution Note:** Requires `sudo pigpiod` for hardware, `mosquitto` broker actively running, and a local web server (e.g., `python3 -m http.server`) to serve the frontend and bypass browser security blocks on local files.

### [Lab 4: Soil Moisture Monitor](#)
This project implements a Soil Moisture Monitoring and Automatic Irrigation System as a multi-layer IoT application built on top of a Virtual Smart Space (VSS). The laboratory is divided into two main parts, exploring both custom RESTful architectures and the Atlas Thing Middleware framework.

* **Part 1: Service and Edge Layers**
  * The system reads soil moisture data from a capacitive sensor connected to RPi-1.
  * Based on that reading, it drives three actuators on RPi-2 (an RGB LED, a buzzer, and a servo-controlled pump) to provide real-time feedback and automatic irrigation.
  * The two RPi platforms expose their capabilities as RESTful microservices via HTTP servers.
  * A graphical IDE running on the Edge allows the user to compose the application logic dynamically using condition-based and order-based relationships. 
  * An Automatic Dashboard was also developed as a hardcoded monitoring and irrigation baseline to validate the setup independently of the IDE.

* **Part 2: Atlas Thing Middleware**
  * The system is extended to the Atlas Thing Middleware framework. 
  * The entire hardware setup (sensor and actuators across both RPis) is aggregated and modeled as a single Atlas Thing using the IoT-DDL declarative XML language.
  * The middleware automatically generates microservices and broadcasts capabilities to the VSS via JSON tweet messages.
  * A Python demo application interacts exclusively with the Atlas middleware via its TCP API to run a complete soil moisture monitoring and automatic irrigation cycle.

* **Hardware Interaction:**
  * **RPi-1 (Sensor):** Capacitive moisture sensor connected via I2C to an ADS1115 ADC.
  * **RPi-2 (Actuators):** Actuators driven via software PWM, including an RGB LED for moisture level indication, a passive buzzer for critical alerts, and a servo motor for the water pump valve.

* **Technologies:** C++ (REST services), HTML/JS/CSS (Web IDE & Dashboard), IoT-DDL (XML), Python (Demo App), Atlas API.

### [Lab Final: Atlas IoT IDE - Smart Space Manager](#)
The final laboratory focuses on orchestrating distributed IoT devices and services within a Smart Space using the **Atlas Middleware** architecture. It provides a web-based visual programming environment (IDE) to dynamically discover, manage, and program IoT "Things" via a node-based interface.

* **Features & Workflows:**
  * **Auto-Discovery:** Implements a "Freeze on Startup" scanning phase, capturing UDP multicast beacons to map active Things and Services across the local network before user interaction.
  * **Real-Time Dashboard:** Network topology and device states are bound dynamically to the frontend via WebSockets, providing instantaneous UI updates without HTTP polling.
  * **Visual Node Editor:** Integrates the **Drawflow** library for a drag-and-drop canvas. Users can visually wire inputs (Sensors) to outputs (Actuators), with auto-generated contextual configurations (e.g., color dropdowns for LEDs, bin/raw values for sensors).
* **Backend Architecture:** Built with **Python 3**, **Flask**, and **Flask-SocketIO**. A dedicated background daemon listens on the `232.1.1.1:1235` UDP Multicast group for incoming Atlas JSON Tweets. App deployment and halt commands are transmitted back to the edge hardware via TCP sockets (Port 6668).
* **Frontend Technologies:** A responsive, dark-themed ("cyber") UI built entirely with **Vanilla JS**, **HTML/CSS**, and **Bootstrap 5**, bridging the physical Atlas network into the browser.
* **Execution Note:** Requires `pip install flask flask-socketio`. Start the bridge server with `python server.py` and access the IDE locally at `http://localhost:5000`.
