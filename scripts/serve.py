#!/usr/bin/env python3
"""Static file server for local development.

Same as `python3 -m http.server`, plus:
  * `Cache-Control: no-cache` so the browser re-checks files after you update
    the app (otherwise stale ES modules can be served from the cache);
  * listens on IPv6 and IPv4, so both http://localhost and http://127.0.0.1 work.

Usage (from the project root):  python3 scripts/serve.py [port]   (default 8000)
"""
import http.server
import socket
import sys
from functools import partial
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".mjs": "text/javascript"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, fmt, *args):  # quieter logs: only errors
        if args and str(args[1]).startswith(("4", "5")):
            super().log_message(fmt, *args)


class DualStackServer(http.server.ThreadingHTTPServer):
    address_family = socket.AF_INET6

    def server_bind(self):
        try:
            self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
        except (AttributeError, OSError):
            pass
        super().server_bind()


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    handler = partial(Handler, directory=str(ROOT))
    try:
        server = DualStackServer(("::", port), handler)
    except OSError:
        server = http.server.ThreadingHTTPServer(("0.0.0.0", port), handler)
    print(f"Serving {ROOT} at http://localhost:{port}  (Ctrl+C to stop)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
