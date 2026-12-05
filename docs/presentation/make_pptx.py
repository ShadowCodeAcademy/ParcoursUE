"""
Genere docs/presentation/presentation.pptx a partir du plan de soutenance.

    pip install python-pptx
    python docs/presentation/make_pptx.py

18 diapositives, format 16:9, une idee par diapositive.
"""

from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN
from pptx.util import Emu, Inches, Pt

NAVY = RGBColor(0x10, 0x22, 0x3A)
TEAL = RGBColor(0x1E, 0x8E, 0x8A)
GREY = RGBColor(0x55, 0x5F, 0x6B)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
LIGHT = RGBColor(0xF2, 0xF5, 0xF8)

TITLE = "ParcoursUE - scolarite et prerequis"
SUBTITLE = "IFT533 - Bases de donnees non structurées (NoSQL) - sujet P09"
AUTHORS = "LISSOUBO SOBSOUKA Anicet Maiche  ·  KEMGANG KONNY"

SLIDES = [
    (
        "Le probleme",
        [
            "Trois objets : le dossier de l'etudiant, la maquette, les regles d'inscription.",
            "Un dossier se lit en entier : releve, 40 UE, evaluations, moyennes.",
            "Un parcours se traverse : prerequis directs et indirects, profondeur variable.",
            "Une maquette peut contenir un cycle : une UE devient alors inaccessible.",
            "Enjeu : choisir deux modeles qui servent chacune de ces lectures.",
        ],
    ),
    (
        "Choix des bases : documentaire + graphe",
        [
            "MongoDB (principale) : dossier etudiant, notes imbriquees par semestre, champs derives indexes.",
            "Neo4j (secondaire) : maquette, prerequis, validations ; chemins et cycles natifs.",
            "PostgreSQL ferait mieux l'atomicite inter-entites, moins bien les parcours de profondeur variable.",
            "Cassandra et Redis ecartes : pas de serie temporelle, pas de besoin de cache critique.",
        ],
    ),
    (
        "Modele documentaire : un document par etudiant",
        [
            "Notes imbriquees et regroupees par semestre (motif bucket) : lecture complete en une requete.",
            "Champs denormalises : intitule et credits de l'UE, moyenneGenerale, creditsValides.",
            "version : entier du verrouillage optimiste (E5).",
            "Validateur $jsonSchema strict : notes bornees 0-20, semestres S1 a S6.",
            "Index : matricule unique, filiere+promotion, moyenneGenerale, semestres.ues.code (multikey).",
        ],
    ),
    (
        "Modele graphe : trois types de relations",
        [
            "(:Filiere)-[:PROPOSE]->(:UE) - six filieres, 300 UE.",
            "(:UE)-[:PREREQUIS_DE]->(:UE) - sens : a est prerequis de b.",
            "(:Etudiant)-[:A_SUIVI {note, valide}]->(:UE) - 200 000 validations.",
            "Le sens choisi rend Q2 (remontee) et Q3 (descente) naturels.",
            "Contraintes d'unicite : UE.code, Etudiant.matricule, Filiere.code.",
        ],
    ),
    (
        "Architecture : trois noeuds Mongo, un graphe, une API",
        [
            "docker compose : keyfile, mongo1/2/3 (rs0), mongo-init, neo4j, api.",
            "Primaire mongo1 (priorite 2), secondaires mongo2 et mongo3.",
            "Ecritures de l'API en w: majority ; lectures de releves possibles sur secondaire.",
            "Neo4j Community n'est pas distribuable : E3 porte donc sur MongoDB.",
            "Quatre commandes de l'hote a la demonstration complete.",
        ],
    ),
    (
        "Interface web : la meme API dans le navigateur",
        [
            "GET /ui : page statique servie par l'API, sans build ni dependance.",
            "Quatre vues : vue d'ensemble, releve, UE et prerequis, reussite.",
            "Vue d'ensemble : volumetrie, moyennes par promotion, filieres, cycles.",
            "Releve et prerequis : une requete par matricule ou par code d'UE.",
            "Lecture seule : la saisie de note reste protegee par x-api-key.",
        ],
    ),
    (
        "Distribution : ce que coute la coherence",
        [
            "Experience : ecriture continue toutes les 50 ms, arret du primaire, mesure de l'election.",
            "w = 1 : disponible, mais des ecritures acquittees peuvent disparaitre au basculement.",
            "w = majority : les ecritures acceptees survivent, au prix d'un aller-retour et de refus pendant l'election.",
            "Mesures rapportees : acquittees, en erreur, indisponibilite percue, ecritures perdues.",
            "Protocole reproductible : scripts/panne.js affiche le primaire et la commande a lancer.",
        ],
    ),
    (
        "Panne : ce que les chiffres disent",
        [
            "Trois mesures : w:1 avec rejeu, w:majority, w:1 sans rejeu.",
            "w:1 avec rejeu : 1 383 ecritures acquittees, 0 perdue (28,9 ms).",
            "w:majority : 1 470 ecritures, 0 perdue, 30,6 ms.",
            "w:1 sans rejeu : 569 acquittees, 197 en erreur, 128 perdues.",
            "mongo1 revient et annule ces 128 ops au rollback (441 documents).",
        ],
    ),
    (
        "CAP et PACELC",
        [
            "Pendant la panne (C/A) : MongoDB avec majorite = CP ; il refuse puis elit un nouveau primaire.",
            "Hors panne (P/L) : majority ajoute de la latence, w=1 privilegie la vitesse.",
            "Choix du projet : w: majority pour les notes - perdre une note est inacceptable.",
            "Neo4j : coherence immediate, disponibilite liee au seul conteneur, referentiel rechargeable.",
            "Fenetre d'incoherence inter-bases assumee : quelques millisecondes, jamais une inscription indue.",
        ],
    ),
    (
        "Concurrence : deux enseignants, une note",
        [
            "Sans controle : deux lectures de la meme version, deux ecritures -> mise a jour perdue.",
            "Version optimiste : filtre { matricule, version }, $inc sur la version.",
            "La seconde ecriture ne correspond plus au filtre -> matchedCount = 0 -> HTTP 409.",
            "La reponse indique la version courante et la note actuelle : l'enseignant recharge et renvoie.",
            "Verifie par un test d'integration : deux POST simultanes -> 200 puis 409.",
        ],
    ),
    (
        "Graphe de prerequis : Q2 et Q4",
        [
            "Q2 : chemin (x:UE)-[:PREREQUIS_DE*1..10]->(u:UE), distance minimale par UE.",
            "La borne 1..10 protege des chemins infinis, meme avec un cycle injecte.",
            "Q4 : shortestPath depuis les UE deja validees par l'etudiant vers l'UE cible.",
            "Resultat : la progression minimale, pas un chemin abstrait dans la maquette.",
            "Q3 combine chemin inverse et attribut de relation (valide = false).",
        ],
    ),
    (
        "Detection de cycles : F4",
        [
            "Strategie 1 : apoc.nodes.cycles si l'extension est chargee.",
            "Strategie 2 : repli sur un DFS local sur les aretes extraites du graphe.",
            "Le DFS est teste unitairement : cycle simple, boucle sur soi, limite de resultats.",
            "Demonstration : scripts/cycle.js --add injecte S6 -> S1, la detection le signale.",
            "La maquette generee est un DAG par construction (prerequis d'un semestre anterieur).",
        ],
    ),
    (
        "Analyses : reussite, promotions, goulots",
        [
            "Q6 : $unwind des semestres et des UE, $group par code d'UE, $round des taux.",
            "Q9 : moyenne, minimum, maximum et credits moyens par promotion.",
            "$facet + $bucket : repartition par filiere et mentions.",
            "Q8 : taux d'echec (MongoDB) x dependants transitifs (Neo4j), jointure applicative.",
            "Un goulot = beaucoup d'echecs et beaucoup d'UE qui en dependent.",
        ],
    ),
    (
        "Performance : index avant / apres",
        [
            "Q5 : COLLSCAN sur 5 000 documents -> IXSCAN sur la plage de moyennes.",
            "Recherche par UE : index multikey semestres.ues.code.",
            "scripts/bench.js supprime l'index, explique 3 fois, recree, reexplique.",
            "Rapporte docsExamined, keysExamined, executionTimeMillis et le plan gagnant.",
            "Lecon : un index selectif change le cout ; un index multikey peu selectif beaucoup moins.",
        ],
    ),
    (
        "Reproductibilite et qualite",
        [
            "Graine fixe : 5 000 etudiants, 300 UE, 200 000 notes, deux executions identiques.",
            "27 tests unitaires sans base + 6 tests d'integration avec bases.",
            "scripts/demo.sh rejoue Q1 a Q10 et le conflit de version.",
            "Generation : UNWIND par lots de 5 000 pour les 200 000 relations Neo4j.",
            "Quatre commandes de l'hote a la demonstration, aucun fichier volumineux versionne.",
        ],
    ),
    (
        "Limites et perspectives",
        [
            "Pas de transaction inter-bases : outbox et change streams comme evolution.",
            "Neo4j Community non distribue : E3 porte sur MongoDB.",
            "Droits simplifies : un utilisateur Mongo, une cle d'API partagee.",
            "Champs derives maintenus applicativement : une edition directe les desynchronise.",
            "Perspectives : simulateur « et si je valide cette UE ? », contrainte de DAG, droits par utilisateur.",
        ],
    ),
]

# Une diapositive de titre, n sections, la diapositive des requetes.
TOTAL = 2 + len(SLIDES)

QUERIES = [
    ("Q1", "releve d'un etudiant", "MongoDB"),
    ("Q2", "prerequis directs et indirects", "Neo4j"),
    ("Q3", "etudiants bloques par une UE", "Neo4j"),
    ("Q4", "plus court chemin vers une UE", "Neo4j"),
    ("Q5", "etudiants sous la moyenne", "MongoDB"),
    ("Q6", "taux de reussite par UE", "agregation"),
    ("Q7", "controle d'inscription", "Neo4j"),
    ("Q8", "UE goulots d'etranglement", "les deux"),
    ("Q9", "moyennes par promotion", "agregation"),
    ("Q10", "cycles de prerequis", "Neo4j"),
]


def add_textbox(slide, text, left, top, width, height, size=18, bold=False, color=GREY, align=PP_ALIGN.LEFT):
    box = slide.shapes.add_textbox(left, top, width, height)
    frame = box.text_frame
    frame.word_wrap = True
    paragraph = frame.paragraphs[0]
    paragraph.text = text
    paragraph.alignment = align
    run = paragraph.runs[0]
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = color
    run.font.name = "Calibri"
    return box


def title_slide(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    background = slide.shapes.add_shape(1, 0, 0, prs.slide_width, prs.slide_height)
    background.fill.solid()
    background.fill.fore_color.rgb = NAVY
    background.line.fill.background()

    band = slide.shapes.add_shape(1, 0, Inches(4.55), prs.slide_width, Emu(60000))
    band.fill.solid()
    band.fill.fore_color.rgb = TEAL
    band.line.fill.background()

    add_textbox(slide, "P09 - ParcoursUE", Inches(0.9), Inches(1.35), Inches(11.5), Inches(0.6),
                size=20, bold=True, color=TEAL)
    add_textbox(slide, TITLE, Inches(0.9), Inches(2.0), Inches(11.5), Inches(1.9),
                size=44, bold=True, color=WHITE)
    add_textbox(slide, SUBTITLE, Inches(0.9), Inches(3.75), Inches(11.5), Inches(0.6),
                size=18, color=RGBColor(0xC9, 0xD4, 0xE0))
    add_textbox(slide, AUTHORS, Inches(0.9), Inches(4.85), Inches(11.5), Inches(0.5),
                size=16, color=WHITE)
    add_textbox(slide, "IUT - Universite de Ngaoundere  ·  2026-2027  ·  MongoDB + Neo4j",
                Inches(0.9), Inches(5.35), Inches(11.5), Inches(0.5), size=13,
                color=RGBColor(0x9F, 0xB0, 0xC4))


def section_slide(prs, title, bullets, number):
    slide = prs.slides.add_slide(prs.slide_layouts[6])

    accent = slide.shapes.add_shape(1, 0, 0, Emu(120000), prs.slide_height)
    accent.fill.solid()
    accent.fill.fore_color.rgb = TEAL
    accent.line.fill.background()

    add_textbox(slide, title, Inches(0.75), Inches(0.55), Inches(11.8), Inches(0.9),
                size=30, bold=True, color=NAVY)

    rule = slide.shapes.add_shape(1, Inches(0.8), Inches(1.45), Inches(1.6), Emu(50000))
    rule.fill.solid()
    rule.fill.fore_color.rgb = TEAL
    rule.line.fill.background()

    box = slide.shapes.add_textbox(Inches(0.8), Inches(1.85), Inches(11.6), Inches(4.9))
    frame = box.text_frame
    frame.word_wrap = True
    for index, bullet in enumerate(bullets):
        paragraph = frame.paragraphs[0] if index == 0 else frame.add_paragraph()
        paragraph.text = f"-  {bullet}"
        paragraph.space_after = Pt(12)
        run = paragraph.runs[0]
        run.font.size = Pt(17)
        run.font.color.rgb = RGBColor(0x2B, 0x33, 0x3D)
        run.font.name = "Calibri"

    add_textbox(slide, f"{number}/{TOTAL}", Inches(11.6), Inches(6.85), Inches(1.0), Inches(0.4),
                size=11, color=RGBColor(0x93, 0x9E, 0xAB), align=PP_ALIGN.RIGHT)


def queries_slide(prs, number):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    accent = slide.shapes.add_shape(1, 0, 0, Emu(120000), prs.slide_height)
    accent.fill.solid()
    accent.fill.fore_color.rgb = TEAL
    accent.line.fill.background()

    add_textbox(slide, "Dix requetes metier avant tout modele", Inches(0.75), Inches(0.55),
                Inches(11.8), Inches(0.9), size=30, bold=True, color=NAVY)
    rule = slide.shapes.add_shape(1, Inches(0.8), Inches(1.45), Inches(1.6), Emu(50000))
    rule.fill.solid()
    rule.fill.fore_color.rgb = TEAL
    rule.line.fill.background()

    rows = len(QUERIES) + 1
    table_shape = slide.shapes.add_table(rows, 3, Inches(0.8), Inches(1.75), Inches(11.5), Inches(4.7))
    table = table_shape.table
    table.columns[0].width = Inches(1.1)
    table.columns[1].width = Inches(7.4)
    table.columns[2].width = Inches(3.0)

    headers = ("Code", "Requete", "Base")
    for column, header in enumerate(headers):
        cell = table.cell(0, column)
        cell.text = header
        for paragraph in cell.text_frame.paragraphs:
            for run in paragraph.runs:
                run.font.bold = True
                run.font.size = Pt(13)
                run.font.color.rgb = WHITE
        cell.fill.solid()
        cell.fill.fore_color.rgb = NAVY

    for row_index, (code, label, base) in enumerate(QUERIES, start=1):
        for column, value in enumerate((code, label, base)):
            cell = table.cell(row_index, column)
            cell.text = value
            for paragraph in cell.text_frame.paragraphs:
                for run in paragraph.runs:
                    run.font.size = Pt(12)
                    run.font.color.rgb = RGBColor(0x2B, 0x33, 0x3D)
            cell.fill.solid()
            cell.fill.fore_color.rgb = LIGHT if row_index % 2 == 0 else WHITE

    add_textbox(slide, f"{number}/{TOTAL}", Inches(11.6), Inches(6.85), Inches(1.0), Inches(0.4),
                size=11, color=RGBColor(0x93, 0x9E, 0xAB), align=PP_ALIGN.RIGHT)


def build():
    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)

    title_slide(prs)
    number = 2
    # Diapositive 3 = tableau des requetes, inseree a sa place dans le plan.
    for index, (title, bullets) in enumerate(SLIDES):
        if index == 2:
            queries_slide(prs, number)
            number += 1
        section_slide(prs, title, bullets, number)
        number += 1

    target = Path(__file__).with_name("presentation.pptx")
    prs.save(target)
    print(f"ecrit {target} ({number - 1} diapositives)")


if __name__ == "__main__":
    build()
