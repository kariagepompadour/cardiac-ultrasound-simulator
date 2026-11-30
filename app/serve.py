#!/usr/bin/env python3
"""Static server for the prototype, plus the phone-probe relay (see relay.py).

    python3 serve.py [port]      ->  http://127.0.0.1:8000/          (local use, listens on 127.0.0.1 only)
    PORT=10000 python3 serve.py  ->  listens on 0.0.0.0:$PORT        (hosting, e.g. Render; HTTPS is provided by the host)

Serves .gz as plain application/octet-stream (no Content-Encoding), which the loader expects.
Without this server (plain static hosting) the app still works; only the phone-probe pairing is unavailable.
"""
import http.server, json, os, sys, threading
from urllib.parse import urlsplit

from relay import RelayMixin


class H(RelayMixin, http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".gz": "application/octet-stream", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json"}

    def setup(self):
        super().setup()
        self.connection.settimeout(15)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        super().end_headers()

    def log_message(self, format, *args):
        pass  # the pairing token must never reach an access log

    def send_json(self, status, value):
        if status >= 400:
            self.close_connection = True
        payload = json.dumps(value, allow_nan=False, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        if self.close_connection:
            self.send_header("Connection", "close")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(payload)

    def _is_source(self, path):
        return path.endswith((".py", ".pyc")) or "/__pycache__/" in path

    def do_GET(self):
        parsed = urlsplit(self.path)
        if parsed.path == "/healthz":
            self.send_json(200, {"ok": True}); return
        if parsed.path.startswith("/api/web/"):
            self.relay_get(parsed); return
        if self._is_source(parsed.path):
            self.send_json(404, {"error": "Not found"}); return
        super().do_GET()

    def do_HEAD(self):
        parsed = urlsplit(self.path)
        if parsed.path.startswith("/api/") or self._is_source(parsed.path):
            self.send_json(404, {"error": "Not found"}); return
        super().do_HEAD()

    def do_POST(self):
        parsed = urlsplit(self.path)
        if parsed.path.startswith("/api/web/"):
            self.relay_post(parsed); return
        self.send_json(404, {"error": "Not found"})


class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, *a, **k):
        self.slots = threading.BoundedSemaphore(64)
        super().__init__(*a, **k)

    def process_request(self, request, client_address):
        if not self.slots.acquire(blocking=False):
            request.close(); return
        super().process_request(request, client_address)

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.slots.release()


if __name__ == "__main__":
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    hosted = "PORT" in os.environ
    port = int(os.environ["PORT"]) if hosted else (int(sys.argv[1]) if len(sys.argv) > 1 else 8000)
    host = "0.0.0.0" if hosted else "127.0.0.1"
    print(f"http://{host}:{port}/  (Ctrl+C to stop)", flush=True)
    Server((host, port), H).serve_forever()
