#!/usr/bin/env python3
"""Small stdlib HTTP mock for the BloodCount prediction API."""

import json
import os
import re
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote


PORT = int(os.environ.get("PORT", "8101"))
DELAY_SECONDS = max(0, int(os.environ.get("MOCK_DELAY_MS", "200"))) / 1000
UPSTREAM_NAME = os.environ.get("MOCK_UPSTREAM_NAME", "mock-ai")
# Leading pattern only, same rule as toAnswer() in web/lib/rules.ts.
COUNTS = re.compile(r"r(\d{1,3})_w(\d{1,3})_p(\d{1,3})(?!\d)", re.IGNORECASE)


def filename_from_request(handler):
    """Use the contract header, falling back to a UTF-8 body prefix.

    The body is always drained: closing a socket with unread bytes sends a TCP
    reset, which NGINX reports as an upstream error for multi-megabyte images.
    """
    left = int(handler.headers.get("Content-Length", "0") or 0)
    prefix = b""
    while left > 0:
        chunk = handler.rfile.read(min(left, 65536))
        if not chunk:
            break
        prefix = prefix or chunk[:4096]
        left -= len(chunk)
    name = handler.headers.get("X-Item-Name", "")
    return unquote(name) if name else prefix.decode("utf-8", "ignore")


def model_counts(name):
    match = COUNTS.match(re.split(r"[\\/]", name)[-1])
    if not match:
        return 12, 1, 1
    return tuple(min(999, int(value)) for value in match.groups())


class Handler(BaseHTTPRequestHandler):
    server_version = "BloodCountMock/1.0"

    def respond(self, status, payload):
        body = json.dumps(payload, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Request-Id", uuid.uuid4().hex)
        self.send_header("X-Upstream", UPSTREAM_NAME)
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if self.path != "/predict":
            self.respond(404, {"error": "not_found"})
            return

        name = filename_from_request(self)
        attempt_text = self.headers.get("X-Attempt", "1")
        try:
            attempt = int(attempt_text)
        except ValueError:
            attempt = 1

        if DELAY_SECONDS:
            time.sleep(DELAY_SECONDS)
        lowered = name.lower()
        if "poison" in lowered or ("fail2" in lowered and attempt <= 2):
            self.respond(500, {"error": "mock_failure"})
            return

        rbc, wbc, plt = model_counts(name)
        boxes = []
        classes = (("RBC", rbc), ("WBC", wbc), ("Platelets", plt))
        for cls, count in classes:
            for index in range(count):
                x = (index % 100) * 2
                y = (index // 100) * 2
                boxes.append({"cls": cls, "conf": 0.9, "xyxy": [x, y, x + 1, y + 1]})
        self.respond(200, {"boxes": boxes, "conf_threshold": 0.25, "imgsz": 640})

    def log_message(self, fmt, *args):
        # Keep container logs quiet; NGINX owns the required access log.
        return


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
