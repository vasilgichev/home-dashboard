#!/usr/bin/env python3
"""Runs the dashboard tests in headless Chrome: python3 tests/run.py [part of a test's name]

Needs only Python and Chrome. The same tests also run in any browser at /tests/.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import quote

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHROMES = [
    'google-chrome', 'chromium', 'chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
]
TIMEOUT = 180

results = None
finished = threading.Event()


class Handler(SimpleHTTPRequestHandler):
    def do_POST(self):
        global results
        results = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        self.send_response(204)
        self.end_headers()
        finished.set()

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, *args):
        pass


def main():
    chrome = os.environ.get('CHROME') or next(filter(None, map(shutil.which, CHROMES)), None)
    if not chrome:
        sys.exit('Chrome not found: set CHROME to its path')
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=ROOT))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    only = quote(' '.join(sys.argv[1:]))
    url = f'http://127.0.0.1:{server.server_port}/tests/index.html?report&only={only}'
    # Its own empty profile: never the person's Chrome, tabs or logins.
    profile = tempfile.mkdtemp()
    browser = subprocess.Popen(
        [chrome, '--headless=new', f'--user-data-dir={profile}', '--no-first-run',
         '--disable-extensions', '--mute-audio', '--window-size=1280,900', url],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        finished.wait(TIMEOUT)
    finally:
        browser.terminate()
        browser.wait(10)
        shutil.rmtree(profile, ignore_errors=True)
    if results is None:
        sys.exit(f'No results after {TIMEOUT} s')
    for r in results:
        print(f"ok    {r['name']}" if r['ok'] else f"FAIL  {r['name']}\n      {r['error']}")
    failed = sum(not r['ok'] for r in results)
    print(f'\n{len(results) - failed} passed, {failed} failed')
    sys.exit(1 if failed or not results else 0)


if __name__ == '__main__':
    main()
