#include <wiringPi.h>
#include <softPwm.h>
#include <iostream>
#include <nlohmann/json.hpp>
#include <httplib.h>

// Shortcut for namespaces
using namespace httplib;
using json = nlohmann::json;

// Definition of GPIO pins for actuators
#define LED_R 0
#define LED_G 2
#define LED_B 3
#define BUZZER 21
#define SERVO 5

// Helper function to add CORS headers to the response
void add_cors_headers(Response &res) {
    res.set_header("Access-Control-Allow-Origin", "*");
    res.set_header("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
    res.set_header("Access-Control-Allow-Headers", "Content-Type");
}

// Manifest of services offered by this RPi: every entry describes a service in the format: rpi_id, service, num_params, params[]
json build_service_manifest() {

    // Defining the manifest as a JSON array
    json manifest = json::array();

    // --- SetLED ---
    {
        json svc;
        svc["rpi_id"] = "RPi-2";
        svc["service"] = "SetLED";
        svc["num_params"] = 3;
        svc["params"] = json::array({"r", "g", "b"});  // values in [0-255]
        manifest.push_back(svc);
    }

    // --- SetBuzzer ---
    {
        json svc;
        svc["rpi_id"] = "RPi-2";
        svc["service"] = "SetBuzzer";
        svc["num_params"] = 1;
        svc["params"] = json::array({"state"});  // 0 = off, 1 = on
        manifest.push_back(svc);
    }

    // --- SetPump ---
    {
        json svc;
        svc["rpi_id"] = "RPi-2";
        svc["service"] = "SetPump";
        svc["num_params"] = 1;
        svc["params"] = json::array({"position"});  // 0 = closed, 1 = open
        manifest.push_back(svc);
    }

    return manifest;
}

// Function to set the RGB LED color: r, g, b in [0-255]
void setLED(int r, int g, int b) {
    softPwmWrite(LED_R, (r * 100) / 255);
    softPwmWrite(LED_G, (g * 100) / 255);
    softPwmWrite(LED_B, (b * 100) / 255);
}

// Function to turn the buzzer on or off: state 1 = on (50% duty cycle), state 0 = off
void setBuzzer(int state) {
    softPwmWrite(BUZZER, state == 1 ? 50 : 0);
}

// Function to open or closes the pump via the servo motor: position  1 = open, position 0 = closed
void setPump(int position) {
    if (position == 1) {
        softPwmWrite(SERVO, 24);
    } else {
        softPwmWrite(SERVO, 5);
    }

    // Wait half a second to allow the servo to physically move to the new position
    delay(500);

    // Stop the PWM signal to prevent noise/vibrations
    softPwmWrite(SERVO, 0);
}

// MAIN OF THE ACTUATORS SERVICE
int main() {

    // Initialize WiringPi
    if (wiringPiSetup() == -1) {
        printf("Error: impossible to initialize WiringPi\n");
        return 1;
    }

    // Initialize software PWM for LEDs, Buzzer and Servo
    softPwmCreate(LED_R, 0, 100);
    softPwmCreate(LED_G, 0, 100);
    softPwmCreate(LED_B, 0, 100);
    softPwmCreate(BUZZER, 0, 100);
    softPwmCreate(SERVO, 0, 200);

    // Define the HTTP server and its endpoints
    Server svr;

    // Handle CORS preflight requests
    svr.Options(R"(.*)", [](const Request&, Response& res) {
        add_cors_headers(res);
        res.status = 200;
    });

    // Define the GET /services endpoint to return the service manifest as JSON: dashboard calls this endpoint at startup to discover the services offered
    svr.Get("/services", [](const Request&, Response& res) {
        json manifest = build_service_manifest();
        res.set_content(manifest.dump(), "application/json");
        add_cors_headers(res);
    });

    // Define the POST /led endpoint: calls the setLED() service function with r, g, b values from the JSON body
    svr.Post("/led", [](const Request& req, Response& res) {

        // Parse the JSON body and call the service function
        auto data = json::parse(req.body);
        setLED(data["r"].get<int>(), data["g"].get<int>(), data["b"].get<int>());

        res.set_content("{\"status\":\"success\"}", "application/json");
        add_cors_headers(res);
    });

    // Define the POST /buzzer endpoint: calls the setBuzzer() service function with state from the JSON body
    svr.Post("/buzzer", [](const Request& req, Response& res) {

        // Parse the JSON body and call the service function
        auto data = json::parse(req.body);
        setBuzzer(data["state"].get<int>());

        res.set_content("{\"status\":\"success\"}", "application/json");
        add_cors_headers(res);
    });

    // Define the POST /pump endpoint: calls the setPump() service function with position from the JSON body
    svr.Post("/pump", [](const Request& req, Response& res) {

        // Parse the JSON body and call the service function
        auto data = json::parse(req.body);
        setPump(data["position"].get<int>());

        res.set_content("{\"status\":\"success\"}", "application/json");
        add_cors_headers(res);
    });

    // Start the server and listen on all interfaces at port 8081
    printf("[RPi-2] ACTUATORS service started at http://0.0.0.0:8081\n");
    svr.listen("0.0.0.0", 8081);

    return 0;
}
