# Atlas IoT IDE - Smart Space Manager

Atlas IoT IDE is a web-based visual programming environment and management dashboard designed to orchestrate IoT Smart Spaces. Leveraging the Atlas Middleware network architecture, this IDE allows users to discover, manage, and program distributed IoT devices (Things) and their Services through an intuitive, node-based visual interface. The system bridges local physical networks using UDP Multicast with real-time web interfaces via WebSockets.

## Architecture & Tech Stack

The architecture is divided into a robust Python backend acting as a network bridge and web server, and a lightweight, responsive browser frontend.

**Backend**
* **Python 3**: Core backend runtime.
* **Flask & Flask-SocketIO**: Serves the frontend assets and maintains real-time WebSocket communication.
* **UDP Multicast Daemon**: A background thread listening on `232.1.1.1:1235` to capture network broadcasts from Atlas devices and dispatching deployment commands back to the hardware.

**Frontend**
* **Vanilla JavaScript & HTML/CSS**: Core application logic and structure, without heavy frontend frameworks.
* **Bootstrap 5**: Provides a modern, responsive, and dark-themed UI relying on Flexbox and grid tables (`table-dark`).
* **Drawflow**: A vanilla JS library empowering the visual node-based programming canvas. 

## Prerequisites & Installation

To run the Atlas IoT IDE, you will need **Python 3.x** installed on your system. 

1. **Install Dependencies:**
   Install the required Python packages using pip:
   ```bash
   pip install flask flask-socketio
   ```

2. **Run the Server:**
   Navigate to the `backend` directory (if separate, or root depending on your local layout) and start the Flask server:
   ```bash
   python server.py
   ```
   *The web interface will be accessible at `http://localhost:5000` (or `http://127.0.0.1:5000`).*

## Key Features

* **"Freeze on Startup" Discovery Strategy:** Upon launching, the IDE initiates a 5-second scanning phase. It listens to UDP multicast beacons to discover active Things and Services, locking the UI temporarily and ensuring an accurate snapshot of the Smart Space state before user interaction begins.
* **Real-Time Reactive Tables:** Device and service data are parsed and dynamically bound to the frontend tabs via WebSockets, giving an immediate, organized view of the network topology.
* **Visual Node Editor (Drawflow):** A fully featured drag-and-drop workspace to create IoT recipes.
* **Intelligent Drag & Drop and I/O Pins:** Node logic automatically recognizes Service types. Sensors/Inputs receive only output pins, while Actuators/Outputs receive only input pins, enforcing correct logic flow during application design.

## How to Use the IDE

1. **Initialization:** Open the IDE in your browser. Wait for the **5-second initial scan** to complete while the backend discovers network entities.
2. **Review Topology:** Browse the **Things** and **Services** tabs to review the hardware and endpoints successfully discovered in the environment.
3. **Design Workflows:** 
   * Navigate to the **Apps** tab to access the Drawflow visual canvas.
   * **Drag** available services from the sidebar onto the canvas space.
   * **Configure** node parameters directly via the embedded inputs (`df-config`).
   * **Connect** nodes by drawing links from output pins to input pins.
4. **Action Buttons:** 
   * **Deploy App:** Translates the visual node map into an Atlas app recipe and broadcasts it via Multicast for hardware execution.
   * **Stop App:** Broadcasts a stop command to halt the currently running deployed application.
   * **Save .iot:** Exports the node environment into a JSON `.iot` app signature for local configuration sharing or backup.

## Future Work / Hardware Integration

Physical execution and state manifestation rely entirely on edge devices (such as Raspberry Pis) running the Atlas Middleware. The IDE acts as the orchestrator; deployed Multicast JSON recipes created in the visual canvas are captured, interpreted, and executed by these physical edge nodes in the real world. Future iterations will focus on enhanced hardware telemetry, error reporting directly from the edge, and expanded component libraries.
