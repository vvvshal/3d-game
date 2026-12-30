#!/usr/bin/env python3
"""Build step: inject fx/skfx.js into index.html's bundle + apply source patches.

The game ships as a single built file (React+Three minified into one module
script). SKYSTRIKE FX must live INSIDE that module scope to reuse the bundled
(minified) THREE.js classes, so this script splices it in:

  1. `antialias:!0` -> `antialias:SK_AA()`   (adaptive MSAA; mobile skips it)
  2. inserts fx/skfx.js right before the React root render call.

Idempotency: aborts if the SKYSTRIKE_FX_V1 marker is already present.
Restore with:  git checkout -- index.html   (or re-run from a pristine copy)
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
HTML = ROOT / "index.html"
SRC = ROOT / "fx" / "skfx.js"

MARKER = "SKYSTRIKE_FX_V1"
AA_FROM = "antialias:!0"
AA_TO = "antialias:SK_AA()"
ANCHOR = 'YM.createRoot(document.getElementById("root"))'


def main() -> None:
    html = HTML.read_text()
    if MARKER in html:
        print("already injected (marker present); restore index.html first", file=sys.stderr)
        sys.exit(2)
    skfx = SRC.read_text()
    if "</script" in skfx.lower():
        print("refusing: injection contains </script", file=sys.stderr)
        sys.exit(3)
    if AA_FROM not in html:
        print("anchor missing: %r" % AA_FROM, file=sys.stderr)
        sys.exit(4)
    if html.count(AA_FROM) != 1:
        print("anchor not unique: %r x%d" % (AA_FROM, html.count(AA_FROM)), file=sys.stderr)
        sys.exit(5)
    if html.count(ANCHOR) != 1:
        print("anchor not unique: %r" % ANCHOR, file=sys.stderr)
        sys.exit(6)
    html = html.replace(AA_FROM, AA_TO)
    html = html.replace(ANCHOR, skfx + "\n" + ANCHOR)
    HTML.write_text(html)
    print("injected %d bytes into index.html" % len(skfx))


if __name__ == "__main__":
    main()
