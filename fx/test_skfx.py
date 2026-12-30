#!/usr/bin/env python3
"""Static checks for fx/skfx.js against the pristine bundle.

1. No page-breaking sequences (</script, backticks, ${}).
2. Balanced (), {}, [] outside strings/comments (rough lexer).
3. Every non-SK_*, non-global identifier referenced by skfx.js must be a
   declared binding in the pristine bundle (catches minified-name typos).
4. GLSL generator spot checks (octave injection, entry points, varyings).
"""
import keyword
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "fx" / "skfx.js"

BUNDLE = pathlib.Path("/tmp/index.orig.html")
if not BUNDLE.exists():
    BUNDLE = ROOT / "index.html"  # fallback (may already be injected)

# ---- 1. forbidden sequences ----
text = SRC.read_text()
errors = []


def check(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond:
        errors.append(msg)


check("</script" not in text.lower(), "no </script in injection")
check("`" not in text, "no backticks in injection")
check("${" not in text, "no ${} in injection")

# ---- 2. rough balance (strip strings/comments) ----
stripped = []
i, n = 0, len(text)
state = None  # None | ' | " | // | /*
while i < n:
    c = text[i]
    nxt = text[i + 1] if i + 1 < n else ""
    if state is None:
        if c == "/" and nxt == "/":
            state = "//"; i += 2; continue
        if c == "/" and nxt == "*":
            state = "/*"; i += 2; continue
        if c in "'\"":
            state = c; i += 1; continue
        stripped.append(c); i += 1
    elif state == "//":
        if c == "\n":
            state = None; stripped.append("\n")
        i += 1
    elif state == "/*":
        if c == "*" and nxt == "/":
            state = None; i += 2
        else:
            i += 1
    else:  # in string
        if c == "\\":
            i += 2; continue
        if c == state:
            state = None
        i += 1
check(state is None, "strings/comments terminated")
code = "".join(stripped)
for a, b in [("(", ")"), ("{", "}"), ("[", "]")]:
    check(code.count(a) == code.count(b), "balanced %s%s (%d/%d)" % (a, b, code.count(a), code.count(b)))

# ---- 3. identifier cross-check vs bundle ----
raw_html = BUNDLE.read_text()
m = re.search(r'<script type="module"[^>]*>(.*?)</script>', raw_html, re.S)
bundle = m.group(1)
if "SKYSTRIKE_FX_V1" in bundle:  # strip our own injection for a fair check
    s = bundle.find("// <SKYSTRIKE_FX_V1>")
    e = bundle.find("// </SKYSTRIKE_FX_V1>")
    bundle = bundle[:s] + bundle[e + len("// </SKYSTRIKE_FX_V1>"):]
    bundle = bundle.replace("antialias:SK_AA()", "antialias:!0")

JS_KEYWORDS = set(keyword.kwlist) | {
    "function", "return", "var", "let", "const", "if", "else", "for", "while", "do",
    "new", "this", "typeof", "instanceof", "in", "of", "try", "catch", "finally",
    "throw", "switch", "case", "default", "break", "continue", "class", "extends",
    "super", "true", "false", "null", "undefined", "void", "delete", "yield",
    "await", "async", "static", "get", "import", "export", "from",
}
GLOBALS = {
    "window", "document", "navigator", "localStorage", "performance", "console",
    "Math", "JSON", "Object", "Array", "Float32Array", "Uint8Array", "Set", "Map",
    "Number", "String", "Boolean", "Error", "parseFloat", "parseInt", "isNaN",
    "setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame",
    "Infinity", "NaN", "RegExp", "Promise", "Symbol", "arguments", "constructor",
}
# identifiers defined inside skfx.js itself
# (strip the file's two regex literals first: they contain identifier-like text)
code_nore = code.replace("/Android|iPhone|iPad|iPod|Mobile/i", '""').replace("/__OCT__/g", '""').replace("/iPad|iPhone|iPod/", '""').replace("/Android/", '""')
defined = set(re.findall(r"(?<![\w$])(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)", code_nore))
defined |= {d for d in re.findall(r"(?<![\w$])([A-Za-z_$][\w$]*)\s*=", code_nore) if len(d) > 2}
# multi-declarator continuations: const A=.., B=..
for m in re.finditer(r",\s*([A-Za-z_$][\w$]*)\s*=", code_nore):
    defined.add(m.group(1))
# function params + catch params + loop vars (rough)
for pm in re.findall(r"function\s+[A-Za-z_$][\w$]*\s*\(([^)]*)\)", code):
    for p in pm.split(","):
        p = p.strip()
        if re.match(r"^[A-Za-z_$][\w$]*$", p):
            defined.add(p)
for pm in re.findall(r"catch\s*\(\s*([A-Za-z_$][\w$]*)\s*\)", code_nore):
    defined.add(pm)
for pm in re.findall(r"for\s*\(\s*(?:const|let|var)?\s*([A-Za-z_$][\w$]*)", code_nore):
    defined.add(pm)
# object-method shorthand params like showOnly=function(q), anonymous fns, ctors
for pm in re.findall(r"function\s*\(([^)]*)\)", code_nore) + re.findall(r"constructor\s*\(([^)]*)\)", code_nore):
    for p in pm.split(","):
        p = p.strip()
        if re.match(r"^[A-Za-z_$][\w$]*$", p):
            defined.add(p)
# object literal keys ({key: ...}) are not variable references
for m in re.finditer(r"([{,]\s*)([A-Za-z_$][\w$]*)\s*:", code_nore):
    defined.add(m.group(2))

used = set(re.findall(r"(?<![\w$])([A-Za-z_$][\w$]*)(?![\w$])", code_nore))
# drop property accesses (.foo)
used_props = set(re.findall(r"\.\s*([A-Za-z_$][\w$]*)(?![\w$])", code_nore))
candidates = used - JS_KEYWORDS - GLOBALS - defined - used_props
candidates = {c for c in candidates if not c.startswith("SK_")}
# single letters used as bare globals would be suspicious; keep them flagged too

missing = []
for name in sorted(candidates):
    # declared in bundle? (class/const/let/var/function ...) or assigned at top level
    decl = re.search(r"\b(?:class|function|const|let|var)\s+" + re.escape(name) + r"\b", bundle)
    if decl:
        continue
    # minified multi-declarators: ",NAME=" or ";NAME=" or " NAME=" early definitions
    inline = re.search(r"[,;]\s*" + re.escape(name) + r"\s*=", bundle)
    if inline:
        continue
    missing.append(name)

# expected bundle refs (keep in sync with skfx.js)
EXPECTED = {"Vi", "Ku", "vx", "wi", "ee", "La", "Eo", "$i", "yn", "jl", "lx", "ce",
            "nr", "lw", "ux", "di", "Re", "Ws", "I", "Ut", "_s", "Qi", "mp", "kn",
            "E3", "u3", "c3", "P3", "Vt", "Qe", "gm", "mm",
            "$t", "Dn", "Fn", "Ne", "Rn", "Yn", "bo", "dm", "e3", "fs", "ki", "qs", "t3"}
unexpected = candidates - EXPECTED
check(not unexpected, "no unexpected bundle refs: %s" % sorted(unexpected) if unexpected else "no unexpected bundle refs")
check(not (EXPECTED - candidates), "expected refs all used: %s" % sorted(EXPECTED - candidates) if (EXPECTED - candidates) else "expected refs all used")
for name in sorted(candidates & EXPECTED):
    decl = (re.search(r"\b(?:class|function|const|let|var)\s+" + re.escape(name) + r"\b", bundle)
            or re.search(r"[,;]\s*" + re.escape(name) + r"\s*=", bundle))
    if not decl:
        missing.append(name + " (expected but not declared!)")
check(not missing, "all bundle refs declared%s" % (": " + ",".join(missing) if missing else ""))

# ---- 4. GLSL spot checks on raw builder text ----
check("SK_fbm" in text and "__OCT__" in text, "noise lib has octave placeholder")
for fn in ["SK_OceanVert", "SK_OceanFrag", "SK_SkyVert", "SK_SkyFrag", "SK_PostVert",
           "SK_BrightFrag", "SK_BlurFrag", "SK_CompFrag", "SK_CopyFrag"]:
    check("function %s(" % fn in text, "shader builder %s present" % fn)
check(text.count("vRefl") >= 5, "ocean reflection varying wired")
check("texture2D(uReflTex" in text, "reflection sampled with clamped uv")
check("uBoost" in text, "particle boost hook present")

print("---")
if errors:
    print("FAILURES:", len(errors))
    sys.exit(1)
print("ALL STATIC CHECKS PASSED")
