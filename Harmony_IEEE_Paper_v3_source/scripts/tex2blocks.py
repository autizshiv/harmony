"""Parse Harmony_IEEE_Paper_v3.tex into a list of blocks (JSON) for the Word builder.

Only the constructs used in this paper are handled. Inline text becomes runs:
{"t": text, "b": bool, "i": bool, "sc": bool, "sub": bool, "sup": bool, "mono": bool}
Usage: python tex2blocks.py paper.tex paper.aux out.json
"""
import json
import re
import sys

tex, aux, out = sys.argv[1], sys.argv[2], sys.argv[3]
src = open(tex, encoding="utf-8").read()
auxs = open(aux, encoding="utf-8").read()
LABELS = {m.group(1): m.group(2) for m in re.finditer(r"\\newlabel\{([^}]+)\}\{\{([^}]*)\}", auxs)}
CITES = {m.group(1): m.group(2) for m in re.finditer(r"\\bibcite\{([^}]+)\}\{([^}]+)\}", auxs)}

SYM = {
    r"\tau": "τ", r"\mu": "μ", r"\sigma": "σ", r"\epsilon": "ε", r"\alpha": "α", r"\kappa": "κ",
    r"\geq": "≥", r"\leq": "≤", r"\pm": "±", r"\rightarrow": "→", r"\approx": "≈", r"\times": "×",
    r"\ll": "≪", r"\in": "∈", r"\dagger": "†", r"\lvert": "|", r"\rvert": "|", r"\cdot": "·",
    r"\infty": "∞", r"\sum": "Σ", r"\{": "{", r"\}": "}", r"\,": "\u2009", r"\ ": " ", r"\;": " ",
    r"\!": "", r"\quad": "  ", r"\%": "%", r"\_": "_",
}


def cite_text(keys):
    nums = [CITES[k.strip()] for k in keys.split(",")]
    return ", ".join(f"[{n}]" for n in nums)


def math_runs(m):
    """Very small LaTeX-math to runs converter for inline math in this paper."""
    runs = []
    i = 0

    def add(t, **kw):
        if t:
            runs.append(dict(t=t, **kw))

    while i < len(m):
        c = m[i]
        if c == "\\":
            mm = re.match(r"\\([a-zA-Z]+|.)", m[i:])
            cmd = "\\" + mm.group(1)
            i += len(mm.group(0))
            if cmd in (r"\textsc", r"\text", r"\mathrm", r"\mathbf", r"\hat", r"\bar", r"\texttt"):
                arg, i = group(m, i)
                if cmd == r"\textsc":
                    add(arg, sc=True)
                elif cmd == r"\hat":
                    add(arg + "\u0302", i=True)
                elif cmd == r"\bar":
                    add(arg + "\u0304", i=True)
                elif cmd == r"\mathbf":
                    add(arg, b=True)
                else:
                    add(arg)
            elif cmd in (r"\ln",):
                add("ln ")
            elif cmd in SYM:
                add(SYM[cmd], i=cmd in (r"\tau", r"\mu", r"\sigma", r"\epsilon", r"\alpha", r"\kappa"))
            else:
                add(cmd.strip("\\"))
        elif c in "_^":
            i += 1
            if m[i] == "{":
                arg, i = group(m, i)
            else:
                arg, i = m[i], i + 1
            sub_runs = math_runs(arg)
            for r in sub_runs:
                r["sub" if c == "_" else "sup"] = True
            runs.extend(sub_runs)
        elif c in "{}":
            i += 1
        elif c.isalpha():
            add(c, i=True); i += 1
        elif c == "-":
            add("−"); i += 1
        else:
            add(c); i += 1
    return runs


def group(s, i):
    while s[i] == " ":
        i += 1
    assert s[i] == "{", s[i:i + 30]
    depth, j = 0, i
    while True:
        if s[j] == "{":
            depth += 1
        elif s[j] == "}":
            depth -= 1
            if depth == 0:
                return s[i + 1:j], j + 1
        j += 1


def inline(s, base=None):
    """Convert LaTeX text into runs."""
    base = base or {}
    runs = []

    def add(t, **kw):
        if t:
            d = dict(base); d.update(kw); d["t"] = t
            runs.append(d)

    for a, b in ((r"\'o", "ó"), (r"\'i", "í"), (r"\'e", "é"), (r"\'a", "á"), (r"\v{s}", "š"), (r"\v{c}", "č")):
        s = s.replace(a, b)
    s = s.replace("``", "\u201c").replace("''", "\u201d").replace("---", "\u2014").replace("--", "\u2013")
    s = s.replace("~", "\u00a0").replace("{,}", ",").replace("\\&", "&")
    i, buf = 0, ""
    while i < len(s):
        c = s[i]
        if c == "$":
            add(buf); buf = ""
            j = s.index("$", i + 1)
            for r in math_runs(s[i + 1:j]):
                d = dict(base); d.update(r); runs.append(d)
            i = j + 1
        elif c == "\\":
            mm = re.match(r"\\([a-zA-Z]+\*?|.)", s[i:])
            cmd = "\\" + mm.group(1)
            i += len(mm.group(0))
            if cmd in (r"\textbf", r"\textit", r"\emph", r"\textsc", r"\texttt", r"\phantom", r"\mbox", r"\url"):
                arg, i = group(s, i)
                add(buf); buf = ""
                if cmd == r"\phantom":
                    continue
                kw = {r"\textbf": {"b": True}, r"\textit": {"i": True}, r"\emph": {"i": True},
                      r"\textsc": {"sc": True}, r"\texttt": {"mono": True}, r"\mbox": {}, r"\url": {}}[cmd]
                nb = dict(base); nb.update(kw)
                runs.extend(inline(arg, nb))
            elif cmd == r"\cite":
                arg, i = group(s, i)
                buf += cite_text(arg)
            elif cmd in (r"\ref", r"\eqref"):
                arg, i = group(s, i)
                buf += f"({LABELS[arg]})" if cmd == r"\eqref" else LABELS[arg]
            elif cmd in SYM:
                buf += SYM[cmd]
            elif cmd in (r"\\",):
                buf += " "
            elif cmd in (r"\raggedright", r"\scriptsize", r"\footnotesize", r"\arraybackslash"):
                pass
            else:
                buf += cmd.strip("\\")
        elif c == "{" or c == "}":
            i += 1
        elif c == "\n":
            buf += " "; i += 1
        else:
            buf += c; i += 1
    add(buf)
    # collapse spaces
    for r in runs:
        r["t"] = re.sub(r"[ ]{2,}", " ", r["t"])
    return runs


def strip_comments(s):
    return re.sub(r"(?<!\\)%.*", "", s)


body = src[src.index(r"\begin{abstract}"):src.index(r"\begin{thebibliography}")]
body = strip_comments(body)
blocks = []

abstract = body[body.index(r"\begin{abstract}") + 16:body.index(r"\end{abstract}")].strip()
blocks.append({"k": "abstract", "runs": inline(abstract)})
kw = body[body.index(r"\begin{IEEEkeywords}") + 20:body.index(r"\end{IEEEkeywords}")].strip()
blocks.append({"k": "keywords", "runs": inline(kw)})
rest = body[body.index(r"\end{IEEEkeywords}") + 18:]

# tokenise environments and paragraphs
pos = 0
pat = re.compile(r"\\(section|subsection)\{([^}]*)\}(\\label\{[^}]*\})?|\\begin\{(figure\*?|table\*?|itemize|equation|align|algorithm)\}")
sec_n = 0
sub_n = 0
ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"]


def flush_text(t):
    for para in re.split(r"\n\s*\n", t):
        para = para.strip()
        if para:
            blocks.append({"k": "p", "runs": inline(para)})


def parse_table(env):
    cap = re.search(r"\\caption\{(.*?)\}\n", env).group(1)
    lab = re.search(r"\\label\{([^}]*)\}", env).group(1)
    tab = env[env.index(r"\begin{tabular}"):env.index(r"\end{tabular}")]
    spec_start = tab.index("}{") + 2 if False else None
    # column spec is the group after \begin{tabular}
    _, k = group(tab, len(r"\begin{tabular}"))
    tab = tab[k:]
    note = env[env.index(r"\end{tabular}") + 13:]
    note = note[:note.index(r"\end{table")]
    note = note.replace("}", "", 1) if note.strip().startswith("}") else note
    rows = []
    rule_after = []
    for line in re.split(r"\\\\", tab):
        line = line.strip()
        rules = re.findall(r"\\(toprule|midrule|bottomrule|cmidrule\(lr\)\{[^}]*\})", line)
        line_clean = re.sub(r"\\(toprule|midrule|bottomrule)|\\cmidrule\(lr\)\{[^}]*\}", "", line).strip()
        if rules and rows:
            rows[-1]["rule_below"] = [r for r in rules]
        if not line_clean:
            continue
        cells = []
        for cell in re.split(r"(?<!\\)&", line_clean):
            cell = cell.strip()
            span = 1
            if cell.startswith("\\multicolumn"):
                a1, k1 = group(cell, len("\\multicolumn"))
                _, k2 = group(cell, k1)
                a3, _ = group(cell, k2)
                span, cell = int(a1), a3
            mr = re.match(r"\\multirow\{(\d+)\}\{\*\}\{(.*)\}$", cell, re.S)
            vm = False
            if mr:
                cell, vm = mr.group(2), int(mr.group(1))
            cells.append({"runs": inline(cell), "span": span, "vmerge": vm})
        rows.append({"cells": cells})
    note = re.sub(r"^\\\\\[2pt\]", "", note.strip()).strip()
    note_runs = inline(note.rstrip("}").strip()) if note.strip(" }\n") else []
    return {"k": "table", "num": LABELS[lab], "caption": inline(cap), "rows": rows, "note": note_runs,
            "full": env.startswith(r"\begin{table*}"), "label": lab}


while True:
    m = pat.search(rest, pos)
    if not m:
        flush_text(rest[pos:])
        break
    flush_text(rest[pos:m.start()])
    if m.group(1) == "section":
        sec_n += 1; sub_n = 0
        blocks.append({"k": "h1", "num": ROMAN[sec_n - 1], "text": m.group(2)})
        pos = m.end()
        continue
    if m.group(1) == "subsection":
        sub_n += 1
        blocks.append({"k": "h2", "num": "ABCDEFGH"[sub_n - 1], "text": m.group(2)})
        pos = m.end()
        continue
    env = m.group(4)
    end = rest.index(r"\end{" + env + "}", m.end())
    content = rest[m.start():end + len(r"\end{" + env + "}")]
    pos = end + len(r"\end{" + env + "}")
    if env.startswith("figure"):
        f = re.search(r"\\includegraphics\[width=([0-9.]*)\\(textwidth|columnwidth)\]\{([^}]*)\}", content)
        cap = content[content.index(r"\caption{") + 9:]
        cap, _ = group(r"{" + cap, 0)
        lab = re.search(r"\\label\{([^}]*)\}", content).group(1)
        blocks.append({"k": "fig", "file": f.group(3), "scale": float(f.group(1) or 1),
                       "full": env == "figure*", "num": LABELS[lab], "caption": inline(cap)})
    elif env.startswith("table"):
        blocks.append(parse_table(content))
    elif env == "itemize":
        items = [it.strip() for it in content.split(r"\item")[1:]]
        items[-1] = items[-1].replace(r"\end{itemize}", "").strip()
        blocks.append({"k": "bullets", "items": [inline(it) for it in items]})
    elif env in ("equation", "align"):
        labs = re.findall(r"\\label\{([^}]*)\}", content)
        blocks.append({"k": "eq", "labels": labs, "nums": [LABELS[l] for l in labs]})
    elif env == "algorithm":
        blocks.append({"k": "alg", "num": LABELS["alg:route"]})

# references
bib = src[src.index(r"\begin{thebibliography}{00}") + 27:src.index(r"\end{thebibliography}")]
refs = []
for item in re.split(r"\\bibitem\{", bib)[1:]:
    key, text = item.split("}", 1)
    refs.append({"n": CITES[key], "runs": inline(" ".join(text.split()))})
blocks.append({"k": "refs", "refs": refs})
json.dump(blocks, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(len(blocks), "blocks")
