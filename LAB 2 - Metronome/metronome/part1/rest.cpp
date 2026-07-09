#include "rest.hpp"

// --- IMPLEMENTATION OF REST HELPER FUNCTIONS ---

// Update min/max BPM trackers when a new BPM value is set
void update_min_max(size_t bpm) {
    if (min_bpm == 0 || bpm < min_bpm) 
        min_bpm = bpm;
    if (bpm > max_bpm)
        max_bpm = bpm;
}

// Build an HTTP response with a JSON body and CORS headers
web::http::http_response make_response(int status, web::json::value body) {
    
    // Create the response with the given status code
    web::http::http_response res(status);

    // Add CORS header to allow requests from any origin
    res.headers().add("Access-Control-Allow-Origin", "*");

    // Set the JSON body of the response
    res.set_body(body);

    return res;
}

// Central request dispatcher: handles all incoming HTTP requests and routes
void handle_request(web::http::http_request msg) {

    // Extract the path and method from the incoming request
    auto path = msg.relative_uri().path();
    auto method = msg.method();

    // Handle CORS preflight requests (OPTIONS method) by responding with appropriate headers
    if (method == web::http::methods::OPTIONS) {
        web::http::http_response res(200);
        res.headers().add("Access-Control-Allow-Origin",  "*");
        res.headers().add("Access-Control-Allow-Methods", "GET, PUT, DELETE, OPTIONS");
        res.headers().add("Access-Control-Allow-Headers", "Content-Type");
        msg.reply(res);
        return;
    }

    // GET /bpm
    if (path == "/bpm" && method == web::http::methods::GET) {
        msg.reply(make_response(200, web::json::value::number(current_bpm)));
    }
    // PUT /bpm 
    else if (path == "/bpm" && method == web::http::methods::PUT) {
        
        // Extract the new BPM value from the request body, update state, and respond
        msg.extract_string().then([=](std::string body) {
            try {
                // Convert the body to an integer BPM value, update the current BPM and min/max trackers, and reply with the new BPM
                size_t new_bpm = std::stoul(body);
                current_bpm = new_bpm;
                update_min_max(current_bpm);
                msg.reply(make_response(200, web::json::value::number(current_bpm)));
            } catch (...) {
                // If conversion fails, respond with a 400 bad request and an error message
                msg.reply(make_response(400, web::json::value::string("Error: expected integer")));
            }
        });
    }
    // GET /bpm/min 
    else if (path == "/bpm/min" && method == web::http::methods::GET) {
        msg.reply(make_response(200, web::json::value::number(min_bpm)));
    }
    // DELETE /bpm/min
    else if (path == "/bpm/min" && method == web::http::methods::DEL) {
        min_bpm = 0;
        msg.reply(make_response(200, web::json::value::number(0)));
    }
    // GET /bpm/max
    else if (path == "/bpm/max" && method == web::http::methods::GET) {
        msg.reply(make_response(200, web::json::value::number(max_bpm)));
    }
    // DELETE /bpm/max
    else if (path == "/bpm/max" && method == web::http::methods::DEL) {
        max_bpm = 0;
        msg.reply(make_response(200, web::json::value::number(0)));
    }
    // Error: 404
    else {
        msg.reply(make_response(404, web::json::value::string("Error: not found")));
    }
}