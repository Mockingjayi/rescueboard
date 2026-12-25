from pathlib import Path
import base64, re
base = Path(__file__).resolve().parent.parent
root = base.parent
html = (base / 'index.html').read_text()
css = (base / 'css/styles.css').read_text()
svg = (base / 'assets/pharmacy-shelves.svg').read_bytes()
data = 'data:image/svg+xml;base64,' + base64.b64encode(svg).decode()
html = re.sub(r'<link rel="manifest"[^>]*>\n', '', html)
html = re.sub(r'<link rel="icon"[^>]*>\n', '', html)
html = re.sub(r'<link rel="apple-touch-icon"[^>]*>\n', '', html)
html = html.replace('<link rel="stylesheet" href="css/styles.css">', '<style>\n' + css + '\n</style>')
html = html.replace('src="assets/pharmacy-shelves.svg"', 'src="' + data + '"')
for name in ['logic.js', 'demo-data.js', 'app.js']:
    js = (base / 'js' / name).read_text()
    if name == 'app.js':
        js = js.replace('navigator.serviceWorker.register("service-worker.js")', 'Promise.resolve()')
    html = html.replace(f'<script src="js/{name}"></script>', '<script>\n' + js + '\n</script>')
out = root / 'RescueBoard-preview.html'
out.write_text(html)
print(out, len(html))
