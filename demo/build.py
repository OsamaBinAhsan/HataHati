# Inlines the QR library so the demo is a single self-contained file: python3 build.py
import pathlib
d = pathlib.Path(__file__).parent
t = (d / "src" / "template.html").read_text()
q = (d / "src" / "qrcode.js").read_text().replace("</script", "<\\/script")
(d / "index.html").write_text(t.replace("/*QRLIB*/", q))
print("built", (d / "index.html").stat().st_size, "bytes")
