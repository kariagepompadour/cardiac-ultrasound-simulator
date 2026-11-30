#!/usr/bin/env python3
"""Tiny local static server for the prototype (file:// cannot fetch the data bundle).

    python3 serve.py [port]      ->  http://127.0.0.1:8000/
Serves .gz as plain application/octet-stream (no Content-Encoding), which the loader expects.
"""
import http.server, os, sys

class H(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".gz": "application/octet-stream", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json"}
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

if __name__ == "__main__":
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    print(f"http://127.0.0.1:{port}/  (Ctrl+C to stop)")
    http.server.ThreadingHTTPServer(("127.0.0.1", port), H).serve_forever()
