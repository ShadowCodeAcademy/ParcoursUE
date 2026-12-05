"""
Genere docs/rapport/rapport.docx a partir de rapport.md.

    pip install python-docx
    python docs/rapport/make_docx.py

Le convertisseur couvre ce que le rapport utilise : titres, paragraphes,
listes, gras / code en ligne, blocs de code et tableaux Markdown.
"""

import math
import re
from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

NAVY = RGBColor(0x10, 0x22, 0x3A)
TEAL = RGBColor(0x1E, 0x8E, 0x8A)
GREY = RGBColor(0x55, 0x5F, 0x6B)
CODE_FOND = "F2F5F8"
ENTETE_FOND = "10223A"

# Geometrie de la page : 21 cm - 2 x 2,2 cm de marge.
MARGE = 2.2
LARGEUR_TEXTE = 21 - 2 * MARGE
MARGE_CELLULE = 0.15  # cm, de chaque cote du texte d'une cellule
CAR_CM = 0.185  # cm par caractere a 8,5 pt (Calibri)
CAR_CM_CODE = 0.155  # cm par caractere a 8 pt (Consolas)

INLINE = re.compile(r"(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)")


def largeur_code(lignes):
    """Taille de police des blocs de code : la plus longue ligne doit tenir."""
    plus_longue = max((len(ligne) for ligne in lignes), default=0)
    disponible = LARGEUR_TEXTE - 1.0
    # largeur d'un caractere a 8 pt : la police est mise a l'echelle ensuite.
    taille = disponible / (CAR_CM_CODE * max(plus_longue, 1) / 8)
    return max(math.floor(min(taille, 8.5) * 2) / 2, 6.0)


def largeurs_colonnes(cellules, colonnes, taille=8.5):
    """Largeurs en cm : d'abord les mots les plus longs, puis l'equilibre."""
    car = CAR_CM * taille / 8.5
    besoins = []
    for index in range(colonnes):
        textes = [ligne[index] if index < len(ligne) else "" for ligne in cellules]
        jetons = max((max((len(mot) for mot in texte.split()), default=0) for texte in textes), default=0)
        moyenne = sum(len(texte) for texte in textes) / max(len(textes), 1)
        minimum = jetons * car + 2 * MARGE_CELLULE
        confort = moyenne * car + 2 * MARGE_CELLULE
        besoins.append((minimum, max(confort, minimum)))

    minimums = [minimum for minimum, _ in besoins]
    if sum(minimums) >= LARGEUR_TEXTE:
        # Un mot plus long que la page : l'appelant reduit la police du tableau.
        return minimums

    reste = LARGEUR_TEXTE - sum(minimums)
    souplesses = [confort - minimum for minimum, confort in besoins]
    total_souplesse = sum(souplesses) or 1
    largeurs = [
        minimum + reste * souplesse / total_souplesse
        for minimum, souplesse in zip(minimums, souplesses)
    ]
    return largeurs


def calibrer(cellules, colonnes):
    """Reduit la police du tableau juste assez pour qu'il tienne dans la page."""
    taille = 8.5
    while True:
        largeurs = largeurs_colonnes(cellules, colonnes, taille)
        if sum(largeurs) <= LARGEUR_TEXTE + 0.01 or taille <= 6.5:
            return taille, largeurs
        taille = round(taille - 0.5, 1)


def fixer_largeur(table, largeurs):
    """Tableau a mise en page fixe : Word ne le deborde plus de la marge."""
    table.autofit = False
    table.allow_autofit = False
    for colonne, largeur in zip(table.columns, largeurs):
        colonne.width = Cm(largeur)
        for cellule in colonne.cells:
            cellule.width = Cm(largeur)


def teinte(element, couleur):
    """Applique un fond de couleur a une cellule ou un paragraphe."""
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), couleur)
    element.append(shd)


def style_code(doc, taille):
    style = doc.styles.add_style("Code", 1)
    style.font.name = "Consolas"
    style.font.size = Pt(taille)
    style.paragraph_format.space_before = Pt(2)
    style.paragraph_format.space_after = Pt(2)
    style.paragraph_format.line_spacing = 1.0
    style.paragraph_format.left_indent = Cm(0.4)
    return style


def ecrire_inline(paragraphe, texte, taille=None):
    """Ecrit un texte Markdown en ligne (**gras**, `code`, *italique*)."""
    for morceau in INLINE.split(texte):
        if not morceau:
            continue
        if morceau.startswith("**") and morceau.endswith("**"):
            run = paragraphe.add_run(morceau[2:-2])
            run.bold = True
        elif morceau.startswith("`") and morceau.endswith("`"):
            run = paragraphe.add_run(morceau[1:-1])
            run.font.name = "Consolas"
            run.font.size = Pt((taille or 10.5) - 1.5)
            run.font.color.rgb = TEAL
        elif morceau.startswith("*") and morceau.endswith("*") and len(morceau) > 2:
            run = paragraphe.add_run(morceau[1:-1])
            run.italic = True
        else:
            run = paragraphe.add_run(morceau)
        if taille:
            run.font.size = Pt(taille)


def bloc_code(doc, lignes):
    for ligne in lignes:
        paragraphe = doc.add_paragraph(ligne if ligne else " ", style="Code")
        teinte(paragraphe._p.get_or_add_pPr(), CODE_FOND)


def ligne_entete(ligne):
    """Repete la ligne d'en-tete quand le tableau continue page suivante."""
    proprietes = ligne._tr.get_or_add_trPr()
    entete = OxmlElement("w:tblHeader")
    entete.set(qn("w:val"), "true")
    proprietes.append(entete)
    none_coupe = OxmlElement("w:cantSplit")
    proprietes.append(none_coupe)


def tableau(doc, lignes):
    cellules = [[c.strip() for c in ligne.strip().strip("|").split("|")] for ligne in lignes]
    entetes, corps = cellules[0], cellules[2:]
    colonnes = max(len(ligne) for ligne in cellules)

    taille, largeurs = calibrer(cellules, colonnes)
    table = doc.add_table(rows=1, cols=colonnes)
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    fixer_largeur(table, largeurs)
    ligne_entete(table.rows[0])

    for index, texte in enumerate(entetes):
        cellule = table.rows[0].cells[index]
        cellule.text = ""
        paragraphe = cellule.paragraphs[0]
        ecrire_inline(paragraphe, texte, taille=taille)
        for run in paragraphe.runs:
            run.bold = True
            run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
        teinte(cellule._tc.get_or_add_tcPr(), ENTETE_FOND)

    for ligne in corps:
        ligne_table = table.add_row()
        coupe = OxmlElement("w:cantSplit")
        ligne_table._tr.get_or_add_trPr().append(coupe)
        for index in range(colonnes):
            texte = ligne[index] if index < len(ligne) else ""
            paragraphe = ligne_table.cells[index].paragraphs[0]
            ecrire_inline(paragraphe, texte, taille=taille)

    doc.add_paragraph()


def pied_de_page(doc, texte):
    paragraphe = doc.sections[0].footer.paragraphs[0]
    paragraphe.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = paragraphe.add_run(f"{texte} - page ")
    run.font.size = Pt(8)
    run.font.color.rgb = GREY

    champ = OxmlElement("w:fldSimple")
    champ.set(qn("w:instr"), "PAGE")
    paragraphe._p.append(champ)


def convertir(source: Path, cible: Path):
    doc = Document()
    lignes = source.read_text(encoding="utf-8").splitlines()

    blocs_code = []
    dedans = False
    for ligne in lignes:
        if ligne.strip().startswith("```"):
            if dedans:
                blocs_code.append(bloc)
            dedans = not dedans
            bloc = []
        elif dedans:
            bloc.append(ligne.rstrip())
    style_code(doc, largeur_code([ligne for bloc in blocs_code for ligne in bloc]))

    normal = doc.styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(10.5)
    doc.styles["Heading 1"].paragraph_format.page_break_before = True
    for section in doc.sections:
        section.top_margin = Cm(2)
        section.bottom_margin = Cm(2)
        section.left_margin = Cm(MARGE)
        section.right_margin = Cm(MARGE)
    index = 0
    tampon = []

    def vider_tampon():
        if tampon:
            paragraphe = doc.add_paragraph()
            paragraphe.paragraph_format.space_after = Pt(6)
            ecrire_inline(paragraphe, " ".join(tampon))
            tampon.clear()

    while index < len(lignes):
        ligne = lignes[index]
        nue = ligne.strip()

        if not nue:
            vider_tampon()
            index += 1
            continue

        if nue.startswith("```"):
            vider_tampon()
            index += 1
            bloc = []
            while index < len(lignes) and not lignes[index].strip().startswith("```"):
                bloc.append(lignes[index].rstrip())
                index += 1
            index += 1
            bloc_code(doc, bloc)
            continue

        if nue.startswith("|") and index + 1 < len(lignes) and set(lignes[index + 1].strip()) <= set("|-: "):
            vider_tampon()
            bloc = []
            while index < len(lignes) and lignes[index].strip().startswith("|"):
                bloc.append(lignes[index])
                index += 1
            tableau(doc, bloc)
            continue

        if nue.startswith("#### "):
            vider_tampon()
            doc.add_heading(nue[5:].strip(), level=3)
            index += 1
            continue

        if nue.startswith("### "):
            vider_tampon()
            doc.add_heading(nue[4:].strip(), level=2)
            index += 1
            continue

        if nue.startswith("## "):
            vider_tampon()
            doc.add_heading(nue[3:].strip(), level=1)
            index += 1
            continue

        if nue.startswith("# "):
            vider_tampon()
            titre = doc.add_heading("", level=0)
            titre.alignment = WD_ALIGN_PARAGRAPH.LEFT
            run = titre.add_run(nue[2:].strip())
            run.font.color.rgb = NAVY
            index += 1
            continue

        if nue == "---":
            vider_tampon()
            index += 1
            continue

        if nue.startswith("- "):
            vider_tampon()
            paragraphe = doc.add_paragraph(style="List Bullet")
            paragraphe.paragraph_format.space_after = Pt(2)
            ecrire_inline(paragraphe, nue[2:].strip())
            index += 1
            continue

        if re.match(r"^\d+\.\s", nue):
            vider_tampon()
            paragraphe = doc.add_paragraph(style="List Number")
            paragraphe.paragraph_format.space_after = Pt(2)
            ecrire_inline(paragraphe, re.sub(r"^\d+\.\s", "", nue))
            index += 1
            continue

        tampon.append(nue)
        index += 1

    vider_tampon()
    pied_de_page(doc, "ParcoursUE - IFT533 P09")
    doc.save(cible)
    print(f"ecrit {cible}")


if __name__ == "__main__":
    base = Path(__file__).parent
    convertir(base / "rapport.md", base / "rapport.docx")
