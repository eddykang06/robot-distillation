"""Build the project page from Markdown: content/page.md + templates/ -> docs/index.html.

Edit content/page.md (e.g. in Obsidian): front matter for the header, then one `# Heading` per section, in page
order; `##` inside a section is a subheader. `# Abstract` gets the abstract layout, `# Episodes` inserts the episode viewer, `# BibTeX` takes a code block.
Math: $...$ inline and $$...$$ on their own lines (rendered by KaTeX). Run `python build.py` (needs `markdown`).
"""

import html
import re
from pathlib import Path

import markdown

ROOT = Path(__file__).parent
SECTION = """    <div class="columns is-centered{outer}">
      <div class="column is-four-fifths">
        <h2 class="title is-3{inner}">{name}</h2>
{body}
      </div>
    </div>"""


def front_matter(text):
    meta, _, body = text.partition("\n---\n")
    fields = dict(line.split(":", 1) for line in meta.strip("-\n").splitlines() if ":" in line)
    return {k.strip(): v.strip() for k, v in fields.items()}, body


def to_html(text):
    """Markdown with $..$ / $$..$$ kept for KaTeX, styled like the page's hand-written HTML."""
    saved = []

    def stash(m):
        display = m.group(1) is not None
        tex = html.escape((m.group(1) if display else m.group(2)).strip(), quote=False)
        saved.append(f"\\[\n  {tex}\n\\]" if display else f"\\({tex}\\)")
        return f"MATHPH{len(saved) - 1}X"

    text = re.sub(r"\$\$(.+?)\$\$|(?<![\\$])\$(?!\s)([^$\n]+?)(?<!\s)\$", stash, text, flags=re.S)
    out = markdown.markdown(text, extensions=["tables"])
    # `# ` starts a page section, so inside a section `##` is a subheader: shown as h4, `###` as h5, and so on
    out = re.sub(r"<(/?)h([2-4])>", lambda m: f"<{m.group(1)}h{int(m.group(2)) + 2}>", out)
    out = out.replace("<strong>", "<b>").replace("</strong>", "</b>").replace("<em>", "<i>").replace("</em>", "</i>")
    out = out.replace("<table>", '<div class="table-container">\n<table class="table is-narrow is-fullwidth">')
    out = out.replace("</table>", "</table>\n</div>")
    return re.sub(r"MATHPH(\d+)X", lambda m: saved[int(m.group(1))], out)


def build():
    meta, body = front_matter((ROOT / "content/page.md").read_text(encoding="utf-8"))
    parts = re.split(r"^# (.+)$", body, flags=re.M)[1:]
    sections, bibtex = [], ""
    for name, text in zip(parts[0::2], parts[1::2]):
        name, text = name.strip(), text.strip()
        if name == "BibTeX":
            code = re.search(r"```[^\n]*\n(.*?)```", text, re.S)
            bibtex = html.escape(code.group(1).rstrip("\n") if code else text, quote=False)
            continue
        if name == "Episodes":
            inner = (ROOT / "templates/episodes.html").read_text(encoding="utf-8").rstrip("\n")
            if text:
                inner = f'        <div class="content has-text-justified">\n{to_html(text)}\n        </div>\n' + inner
        else:
            inner = f'        <div class="content has-text-justified">\n{to_html(text)}\n        </div>'
        abstract = name == "Abstract"
        sections.append(SECTION.format(outer=" has-text-centered" if abstract else "",
                                       inner="" if abstract else " has-text-centered", name=html.escape(name),
                                       body=inner))

    authors = [a.strip() for a in meta["authors"].split(",") if a.strip()]
    starred = any(a.endswith("*") for a in authors)
    author_html = "\n".join(
        f'            <span class="author-block">{html.escape(a.rstrip("*"))}<sup>1{"*" if a.endswith("*") else ""}</sup>'
        f'{"," if i < len(authors) - 1 else ""}</span>' for i, a in enumerate(authors))
    equal = (f'          <div class="is-size-6 publication-authors">\n            <span class="author-block"><sup>*</sup>'
             f'{html.escape(meta.get("equal_contribution", "Equal contribution"))}</span>\n          </div>\n'
             if starred else "")
    paper = meta.get("paper", "")
    paper_attr = f'href="{html.escape(paper)}"\n                   ' if paper else ""
    paper_button = (f'              <span class="link-block">\n                <a {paper_attr}class="external-link button '
                    f'is-normal is-rounded is-dark"{"" if paper else " disabled"}>\n                  <span class="icon">'
                    f'<i class="fas fa-file-pdf"></i></span>\n                  <span>Paper</span>\n                </a>\n'
                    f'              </span>\n')

    values = {
        "title": html.escape(meta["title"]), "authors": author_html, "affiliation": html.escape(meta["affiliation"]),
        "equal_contribution": equal, "paper_button": paper_button, "code": html.escape(meta["code"]),
        "figure": html.escape(meta["figure"]), "figure_alt": html.escape(meta.get("figure_alt", "")),
        "figure_caption": html.escape(meta.get("figure_caption", ""), quote=False),
        "sections": "\n".join(sections), "bibtex": bibtex,
    }
    page = (ROOT / "templates/page.html").read_text(encoding="utf-8")
    for key, value in values.items():
        page = page.replace("{{" + key + "}}", value)
    (ROOT / "docs/index.html").write_text(page, encoding="utf-8")
    print("Built docs/index.html")


if __name__ == "__main__":
    build()
