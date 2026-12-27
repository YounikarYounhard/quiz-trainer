"""Build the static site and assemble one Delphi download from Git-sized inputs."""
from pathlib import Path
from shutil import copy2, copyfileobj, copytree
from zipfile import ZipFile

root = Path(__file__).resolve().parent
output = root / "public"
target = root / "downloads/delphi/Delphi-2007-Lite.zip"

with ZipFile(target, "w") as archive:
    for part in ("delphi2007-1-4.zip", "delphi2007-5-7.zip"):
        with ZipFile(root / "build-input" / part) as source:
            for name in source.namelist():
                if name in archive.namelist():  # Both parts include the same readme.
                    continue
                with source.open(name) as src, archive.open(name, "w") as dst:
                    copyfileobj(src, dst)
    if len(archive.namelist()) != 8:
        raise ValueError("Incomplete Delphi installation kit")

for folder in ("assets", "delphi", "downloads", "tests"):
    copytree(root / folder, output / folder, dirs_exist_ok=True)
for file in ("index.html", "styles.css", "app.js"):
    copy2(root / file, output / file)
