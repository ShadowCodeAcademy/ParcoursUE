"""
Genere docs/rapport/rapport.pdf a partir de docs/rapport/rapport.md.

    pip install markdown xhtml2pdf
    python docs/rapport/make_pdf.py

Le PDF reprend le rapport au format A4 (marges 2 cm, corps 10,5 pt).
Les schemas sont ecrits en Mermaid dans la source (rendus par GitHub) ; le PDF
les conserve sous forme de blocs de code lisibles.
"""

from pathlib import Path

import markdown
from xhtml2pdf import pisa

HERE = Path(__file__).parent
SOURCE = HERE / "rapport.md"
TARGET = HERE / "rapport.pdf"

CSS = """
@page { size: A4; margin: 2.3cm 2.1cm 2.3cm 2.1cm; }
body { font-family: "Times New Roman", serif; font-size: 11pt; line-height: 1.62; color: #1b1b1b; }
h1 { font-size: 21pt; color: #10223a; margin: 0 0 10pt 0; text-align: center; }
h2 { font-size: 14.5pt; color: #10223a; margin-top: 24pt; border-bottom: 1px solid #1e8e8a; padding-bottom: 4pt; }
h3 { font-size: 12pt; color: #1e5f5c; margin-top: 16pt; }
p { text-align: justify; margin: 7pt 0; }
table { width: 100%; margin: 10pt 0; font-size: 9pt; }
th { background: #10223a; color: #ffffff; padding: 4pt 5pt; text-align: left; }
td { border: 0.5pt solid #c8d0d8; padding: 4pt 5pt; vertical-align: top; }
pre { background: #f2f5f8; border-left: 3pt solid #1e8e8a; padding: 6pt; font-family: "Courier New", monospace; font-size: 8.2pt; }
code { font-family: "Courier New", monospace; font-size: 9pt; }
ul, ol { margin: 7pt 0 7pt 16pt; }
li { margin: 3pt 0; text-align: justify; }
hr { border: none; border-top: 0.6pt solid #c8d0d8; margin: 14pt 0; }
"""


def build() -> None:
    text = SOURCE.read_text(encoding="utf-8")
    body = markdown.markdown(
        text,
        extensions=["tables", "fenced_code", "sane_lists", "toc"],
    )
    html = (
        "<html><head><meta charset='utf-8'><title>ParcoursUE - rapport</title>"
        f"<style>{CSS}</style></head><body>{body}</body></html>"
    )

    with TARGET.open("wb") as output:
        result = pisa.CreatePDF(html, dest=output, encoding="utf-8")

    if result.err:
        raise SystemExit(f"echec de la conversion ({result.err} erreurs)")
    print(f"ecrit {TARGET}")


if __name__ == "__main__":
    build()
