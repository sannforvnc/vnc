"""Render actual HTTP responses from synthetic accounts, without exporting cookies."""
import http.server, os, subprocess, threading
from pathlib import Path

def capture(pages):
    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path in pages:
                data=pages[self.path].encode()
                mime="text/html; charset=utf-8"
            elif self.path in ('/assets/site.css','/assets/site.js','/assets/icon.svg','/assets/jakarta.woff2'):
                data=Path('server'+self.path).read_bytes()
                mime={'.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.woff2':'font/woff2'}[Path(self.path).suffix]
            else:
                return self.send_error(404)
            self.send_response(200)
            self.send_header('Content-Type',mime)
            self.end_headers()
            self.wfile.write(data)
        def log_message(self,*args): pass
    def browser(*args):
        return subprocess.check_output(['coderabbit-agent-browser',*args],text=True).strip()
    out=Path(os.environ.get('SCREEN_DIR','/tmp/zeta-screens')).resolve()
    out.mkdir(parents=True,exist_ok=True)
    with http.server.HTTPServer(('127.0.0.1',0),Handler) as httpd:
        threading.Thread(target=httpd.serve_forever,daemon=True).start()
        try:
            for w,h in [(360,800),(414,896),(768,1024),(1440,900)]:
                browser('set','viewport',str(w),str(h))
                for path in pages:
                    browser('open',f'http://127.0.0.1:{httpd.server_port}'+path)
                    assert browser('eval',f'!!document.querySelector("main h1") && innerWidth==={w} && document.documentElement.scrollWidth<=innerWidth')=='true',(path,w)
                    dest=out/f'{path[1:]}-{w}.png'
                    dest.unlink(missing_ok=True)
                    browser('screenshot',str(dest))
                    assert dest.stat().st_size>5000
        finally:
            httpd.shutdown()
