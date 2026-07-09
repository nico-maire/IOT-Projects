#pragma once

#include <string>
#include <cpprest/http_listener.h>      // HTTP server from C++ REST SDK
#include <cpprest/json.h>               // JSON utilities from C++ REST SDK

// Alias for convenience: HTTP listener type used to expose REST endpoints
using http_listener = web::http::experimental::listener::http_listener;

// BPM STATE: shared with main.cpp (with initial values defined there), declared extern here so rest.cpp can read and write them
extern volatile size_t current_bpm;
extern volatile size_t min_bpm;
extern volatile size_t max_bpm;

// --- REST HELPER FUNCTIONS ---

// Update min/max BPM trackers when a new BPM value is set
void update_min_max(size_t bpm);

// Build an HTTP response with a JSON body and CORS headers.
web::http::http_response make_response(int status, web::json::value body);
/* Comment:
   Creates a standardized HTTP response with:
   - the given HTTP status code
   - a JSON body
   - required CORS headers (Access-Control-Allow-Origin) */

// Central request dispatcher: handles all incoming HTTP requests and routes
// Routes by (method, path): GET/PUT /bpm, GET/DELETE /bpm/min, GET/DELETE /bpm/max
void handle_request(web::http::http_request msg);

// --- DEFINITION OF THE REST CLASS ---
class rest {
public:
    // Create and configure an HTTP listener for the given URI 
    static http_listener make_endpoint(const std::string& uri) {
        
        // Create the listener and bind the request handler to all HTTP methods
        http_listener listener(uri);
        
        // Bind the same handler function to all relevant HTTP methods (GET, PUT, DELETE, OPTIONS)
        listener.support(web::http::methods::GET, handle_request);
        listener.support(web::http::methods::PUT, handle_request);
        listener.support(web::http::methods::DEL, handle_request);
        listener.support(web::http::methods::OPTIONS, handle_request);

        return listener;
    }

private:
    // Private constructor to prevent instantiation
    rest() = delete;
};