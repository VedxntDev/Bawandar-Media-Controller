"""Build a reproducible, runtime-only Chrome Web Store upload outside the repo."""
import json
import sys
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

root = Path(__file__).resolve().parents[1]
manifest = json.loads((root / "manifest.json").read_text())
version = manifest["version"]
files = [
    "manifest.json", "adapters.js", "background.js", "popup.html", "popup.js",
    "popup.css", "dashboard.js", "audio.html", "audio.js", *manifest["icons"].values(),
]
output = Path(sys.argv[1]) if len(sys.argv) > 1 else root.parent / f"bawandar-cws-v{version}.zip"
contents = {name: (root / name).read_bytes() for name in files}
with ZipFile(output, "x") as archive:
    for name, data in contents.items():
        info = ZipInfo(name)
        info.external_attr = 0o100644 << 16
        archive.writestr(info, data, compress_type=ZIP_DEFLATED)
with ZipFile(output) as archive:
    if archive.testzip() or {n: archive.read(n) for n in archive.namelist()} != contents:
        raise RuntimeError("Package verification failed")
print(output.resolve())
