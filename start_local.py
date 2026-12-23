from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import webbrowser

folder = Path(__file__).resolve().parent


class LocalOnlyHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(folder), **kwargs)


server = ThreadingHTTPServer(('127.0.0.1', 0), LocalOnlyHandler)
port = server.server_address[1]
url = f'http://127.0.0.1:{port}/index.html'
print(f'Lunar Jeep V10.55 running locally at {url}')
print('Press Ctrl+C here to stop the server.')
webbrowser.open(url)
try:
    server.serve_forever()
except KeyboardInterrupt:
    print('\nStopping local server.')
finally:
    server.server_close()
