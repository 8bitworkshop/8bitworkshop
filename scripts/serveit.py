#!/usr/bin/env python3
import argparse
import http.server

class MyHTTPRequestHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_my_headers()
        http.server.SimpleHTTPRequestHandler.end_headers(self)

    def send_my_headers(self):
        self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    # this serves the whole source tree (.git too), so stay off the network by default
    parser.add_argument('--bind', default='127.0.0.1',
                        help='address to listen on; 0.0.0.0 to test from other devices')
    args = parser.parse_args()
    http.server.test(HandlerClass=MyHTTPRequestHandler, port=8000, bind=args.bind)
