# 本機試玩：python3 serve.py，不留快取，改完重新整理就是最新版
import os
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
os.chdir(os.path.dirname(os.path.abspath(__file__)))
class H(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()
ThreadingHTTPServer(('0.0.0.0', 8790), H).serve_forever()
