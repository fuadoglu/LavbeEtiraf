#!/usr/bin/env python3
"""Check the hand-inked SVGs at their original URLs and optionally refresh favicons."""

import argparse
import json
import shutil
import subprocess
import xml.etree.ElementTree as ET
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "public" / "icons"
SOURCE = ASSETS / "lucide"
PAGE_ICONS = {
    "bell", "book-open", "calendar-days", "flame", "heart", "layers", "message-circle",
    "pen-line", "route", "search", "settings-2", "shield-check", "sparkles",
    "triangle-alert", "user-round", "users-round",
}
CONTROL_ICONS = {
    "arrow-left", "chevron-down", "circle-check", "circle-x", "eye", "feather",
    "info", "languages", "list-filter", "menu", "moon", "share-2", "sun", "x",
}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--render-png", action="store_true",
        help="Regenerate the checked-in PNG fallbacks with ImageMagick 7",
    )
    args = parser.parse_args()
    catalog = json.loads((ROOT / "spec" / "catalog.json").read_text(encoding="utf-8"))
    categories = {category["icon"] for category in catalog["categories"]}

    # The tracked vectors are the originals. Never replace them at build time.
    icons = {path.stem for path in SOURCE.glob("*.svg")}
    missing = (categories | PAGE_ICONS | CONTROL_ICONS) - icons
    if missing:
        raise SystemExit(f"Missing SVG icons: {', '.join(sorted(missing))}")
    for icon in sorted(icons):
        source = SOURCE / f"{icon}.svg"
        svg = ET.parse(source).getroot()
        if svg.get("viewBox") != "0 0 24 24" or not svg.findall("{http://www.w3.org/2000/svg}path"):
            raise SystemExit(f"Expected a 24-unit SVG path icon: {source}")

    if args.render_png and not shutil.which("magick"):
        raise SystemExit("ImageMagick 7 is required only to regenerate favicons.")
    for group, names in (("category", categories), ("page", PAGE_ICONS)):
        folder = ASSETS / f"{group}-favicons"
        if args.render_png:
            folder.mkdir(exist_ok=True)
        for icon in sorted(names):
            png = folder / f"{icon}.png"
            if args.render_png:
                # Supersample the irregular pen strokes before reducing to tab size.
                source = SOURCE / f"{icon}.svg"
                subprocess.run([
                    "magick", "-background", "none", "-density", "1024", f"MSVG:{source}",
                    "-resize", "32x32", "-strip", f"PNG32:{png}",
                ], check=True)
            if not png.is_file():
                raise SystemExit(f"Missing {png}. Run {Path(__file__).name} --render-png.")

    print(f"Checked {len(icons)} local SVG icons and {len(categories) + len(PAGE_ICONS)} favicons.")


if __name__ == "__main__":
    main()
