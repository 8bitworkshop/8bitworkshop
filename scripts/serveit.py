#!/usr/bin/env python3
import argparse
import http.server
import io
import json
import os
import re

# Content Security Policy for each page (see --csp)
CSP_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'csp.json')
CSP_REPORT_PATH = '/csp-report'
# the pages' own copy of the policy, which browsers always enforce
CSP_META_RE = re.compile(rb'<meta\s+http-equiv="Content-Security-Policy"[^>]*>', re.I)

class MyHTTPRequestHandler(http.server.SimpleHTTPRequestHandler):
    csp_header = None  # header name, or None to send no policy
    csp_policies = {}

    def page_name(self):
        return self.path.split('?')[0].split('#')[0].lstrip('/') or 'index.html'

    def send_head(self):
        # report mode must not block anything, so remove the page's <meta> policy
        page = self.page_name()
        if self.csp_header != 'Content-Security-Policy-Report-Only' or page not in self.csp_policies:
            return super().send_head()
        try:
            with open(os.path.join(self.directory, page), 'rb') as f:
                html = CSP_META_RE.sub(b'', f.read())
        except OSError:
            self.send_error(404)
            return None
        self.send_response(200)
        self.send_header('Content-Type', 'text/html')
        self.send_header('Content-Length', str(len(html)))
        self.end_headers()
        return io.BytesIO(html)

    def end_headers(self):
        self.send_my_headers()
        http.server.SimpleHTTPRequestHandler.end_headers(self)

    def send_my_headers(self):
        self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        # only for pages: a worker script with its own policy would be stricter
        # than production, where the policy is a <meta> tag
        page = self.page_name()
        if self.csp_header and page in self.csp_policies:
            policy = self.csp_policies[page] + ['report-uri ' + CSP_REPORT_PATH]
            self.send_header(self.csp_header, '; '.join(policy))

    # browsers POST policy violations here
    def do_POST(self):
        if not self.csp_header or self.path != CSP_REPORT_PATH:
            self.send_error(404)
            return
        body = self.rfile.read(int(self.headers.get('Content-Length', 0)))
        try:
            r = json.loads(body)['csp-report']
            # repr() because these strings come from the page
            print('CSP violation: %r blocked %r at %r line %r' % (
                r.get('effective-directive') or r.get('violated-directive'), r.get('blocked-uri'),
                r.get('source-file') or r.get('document-uri'), r.get('line-number')), flush=True)
        except (ValueError, KeyError, TypeError, AttributeError):
            print('CSP violation: unreadable report', flush=True)
        self.send_response(204)
        self.end_headers()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    # this serves the whole source tree (.git too), so stay off the network by default
    parser.add_argument('--bind', default='127.0.0.1',
                        help='address to listen on; 0.0.0.0 to test from other devices')
    parser.add_argument('--port', type=int, default=8000)
    parser.add_argument('--csp', choices=['enforce', 'report'],
                        help='send the Content Security Policy in csp.json and print violations; '
                             '"report" allows them')
    args = parser.parse_args()
    if args.csp:
        MyHTTPRequestHandler.csp_header = 'Content-Security-Policy' + (
            '-Report-Only' if args.csp == 'report' else '')
        with open(CSP_FILE) as f:
            MyHTTPRequestHandler.csp_policies = json.load(f)
    http.server.test(HandlerClass=MyHTTPRequestHandler, port=args.port, bind=args.bind)
