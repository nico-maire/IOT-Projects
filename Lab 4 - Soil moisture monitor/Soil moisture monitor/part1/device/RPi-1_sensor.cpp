#include <wiringPi.h>
#include <ads1115.h>
#include <iostream>
#include <nlohmann/json.hpp>
#include <httplib.h>

// Shortcut for namespaces
using namespace httplib;
using json = nlohmann::json;

// Definition of I2C address and base for ADS1115
#define ADS_ADDR 0x48
#define ADS_BASE 100

// Helper function to add CORS headers to the response
void add_cors_headers(Response &res) {
    res.set_header("Access-Control-Allow-Origin", "*");
    res.set_header("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.set_header("Access-Control-Allow-Headers", "Content-Type");
}

// Manifest of services offered by this RPi: every entry describes a service in the format: rpi_id, service, num_params, params[]
json build_service_manifest() {

    // Defining the manifest as a JSON array
    json manifest = json::array();

    json svc;
    svc["rpi_id"] = "RPi-1";
    svc["service"] = "ReadMoisture";
    svc["num_params"] = 0;
    svc["params"] = json::array();  // no parameters in input

    // Add the service description to the manifest array
    manifest.push_back(svc);

    return manifest;
}

// Function to read the raw moisture value from the ADS1115 sensor on channel A0
int readMoisture() {
    return analogRead(ADS_BASE + 0);
}

// MAIN OF THE SENSORS SERVICE
int main() {

    // Initialize WiringPi and ADS1115
    if (wiringPiSetup() == -1) {
        printf("Error: impossible to initialize WiringPi\n");
        return 1;
    }

    // Initialize ADS1115 on I2C address 0x48
    ads1115Setup(ADS_BASE, ADS_ADDR);

    // Define the HTTP server and its endpoints
    Server svr;

    // Handle CORS preflight requests
    svr.Options(R"(.*)", [](const Request&, Response& res) {
        add_cors_headers(res);
        res.status = 200;
    });

    // Define the GET /services endpoint to return the service manifest as JSON: dashboard calls this endpoint at startup to discover the services offered
    svr.Get("/services", [](const Request&, Response& res) {

        // Build and return the service manifest
        json manifest = build_service_manifest();
        res.set_content(manifest.dump(), "application/json");
        add_cors_headers(res);
    });

    // Define the GET /moisture endpoint: calls the readMoisture() service function and returns the result as JSON
    svr.Get("/moisture", [](const Request&, Response& res) {

        // Call the service function to read the raw moisture value
        int rawValue = readMoisture();

        // Build the JSON response with the raw value
        json response;
        response["raw"] = rawValue;

        res.set_content(response.dump(), "application/json");
        add_cors_headers(res);
    });

    // Start the server and listen on all interfaces at port 8080
    printf("[RPi-1] SENSORS service started at http://0.0.0.0:8080\n");
    svr.listen("0.0.0.0", 8080);

    return 0;
}
