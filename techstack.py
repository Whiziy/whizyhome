import re, urllib.request

ITEMS = [
    ("HTML", "html5"), ("CSS", "css3"), ("JavaScript", "javascript"),
    ("Flutter", "flutter"), ("Dart", "dart"), ("Python", "python"),
    ("Vercel", "vercel"), ("Git", "git"), ("PHP", "php"),
    ("Bootstrap", "bootstrap"), ("Tailwind", "tailwindcss"), ("MySQL", "mysql"),
    ("TypeScript", "typescript"), ("Next.js", "nextdotjs"),
    ("Node.js", "nodedotjs"), ("Arduino", "arduino"),
]

COLS, CW, CH, GAP = 6, 135, 112, 12
ICON = 40
W = COLS * CW + (COLS - 1) * GAP
rows = -(-len(ITEMS) // COLS)
H = rows * CH + (rows - 1) * GAP


def icon_path(slug):
    url = f"https://cdn.jsdelivr.net/npm/simple-icons@11/icons/{slug}.svg"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        svg = urllib.request.urlopen(req, timeout=20).read().decode()
        return " ".join(re.findall(r'<path[^>]*\sd="([^"]+)"', svg))
    except Exception as e:
        print("gagal:", slug, e)
        return ""


out = [
    f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">',
    '<style>'
    'text{font-family:"JetBrains Mono","DejaVu Sans Mono",Consolas,Menlo,monospace;'
    'font-size:12px;fill:#c9d1d9;text-anchor:middle}'
    '.card{fill:#12141a;stroke:#262a33}'
    '.ic{fill:#c4c7cc}'
    '</style>',
]

for i, (label, slug) in enumerate(ITEMS):
    x = (i % COLS) * (CW + GAP)
    y = (i // COLS) * (CH + GAP)
    d = icon_path(slug)
    delay = f"{i * 0.05:.2f}s"
    out.append(f'<g opacity="0">'
               f'<animate attributeName="opacity" from="0" to="1" begin="{delay}" dur="0.4s" fill="freeze"/>')
    out.append(f'<rect class="card" x="{x}" y="{y}" width="{CW}" height="{CH}" rx="14"/>')
    if d:
        s = ICON / 24
        out.append(f'<g transform="translate({x + CW / 2 - ICON / 2},{y + 24}) scale({s})">'
                   f'<path class="ic" d="{d}"/></g>')
    out.append(f'<text x="{x + CW / 2}" y="{y + 92}">{label}</text>')
    out.append('</g>')

out.append("</svg>")
open("techstack.svg", "w", encoding="utf-8").write("\n".join(out))
print("OK", len(ITEMS), "icons")
