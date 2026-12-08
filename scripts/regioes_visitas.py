"""Regiões de visita do Jardim América e Nova Suíça (docs/data/associacao/regioes_visitas.geojson), do KML "09 - Visitas".

    python scripts/regioes_visitas.py scripts/dados/09_-_Visitas.kml

Os vértices de regiões vizinhas que ficam a até 20 m um do outro (as divisas foram desenhadas à mão, lado a lado) viram
o MESMO ponto, no meio deles (divisa compartilhada), para unir,
dividir e mover pontos funcionarem como nos mapas de Eleição e Conselho Tutelar.
"""
import json, re, sys, math
from pathlib import Path
RAIZ = Path(__file__).resolve().parent.parent
s = Path(sys.argv[1]).read_text(encoding="utf-8", errors="ignore")
regs = []
for pm in re.findall(r"<Placemark[^>]*>(.*?)</Placemark>", s, re.S):
    nome = (re.search(r"<name>([^<]*)</name>", pm) or [None, ""])[1].strip()
    c = re.search(r"<outerBoundaryIs>.*?<coordinates>(.*?)</coordinates>", pm, re.S)
    if not c: continue
    pts = [tuple(map(float, p.split(",")[:2])) for p in c.group(1).split() if "," in p]
    desc = re.sub(r"<[^>]+>", " ", (re.search(r"<description>(.*?)</description>", pm, re.S) or [None, ""])[1]).replace("<![CDATA[", "").replace("]]>", "")
    q = re.search(r"(\d+)\s*Quadras", desc)
    if len(pts) >= 4: regs.append({"nome": nome, "anel": pts, "quadras_kml": int(q.group(1)) if q else None})
KX, KY = 106600.0, 110600.0
todos = [(i, k, p) for i, r in enumerate(regs) for k, p in enumerate(r["anel"])]
grupo = {}; membros = {}
for a in range(len(todos)):
    ia, ka, pa = todos[a]
    if (ia, ka) in grupo: continue
    grupo[(ia, ka)] = pa
    for b in range(a + 1, len(todos)):
        ib, kb, pb = todos[b]
        if ib == ia or (ib, kb) in grupo: continue
        if math.hypot((pa[0] - pb[0]) * KX, (pa[1] - pb[1]) * KY) < 20: grupo[(ib, kb)] = pa; membros.setdefault((ia, ka), [pa]).append(pb)
# cada grupo de pontos vira o ponto médio
medio = {k: (sum(p[0] for p in v) / len(v), sum(p[1] for p in v) / len(v)) for k, v in membros.items()}
for k, v in list(grupo.items()):
    for chave, pts in membros.items():
        if v == pts[0]: grupo[k] = medio[chave]; break
feats = []
for i, r in enumerate(regs):
    anel = [list(map(lambda v: round(v, 7), grupo[(i, k)])) for k in range(len(r["anel"]))]
    if anel[0] != anel[-1]: anel.append(anel[0])
    feats.append({"type": "Feature", "properties": {"id": f"r{i + 1:02d}", "nome": r["nome"], "quadras_kml": r["quadras_kml"]}, "geometry": {"type": "Polygon", "coordinates": [anel]}})
(RAIZ / "docs/data/associacao/regioes_visitas.geojson").write_text(json.dumps({"type": "FeatureCollection", "fonte": "A.M.C. Jardim América, KML \"09 - Visitas\" (07/12/2026)", "features": feats}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
compart = sum(1 for k, v in grupo.items() if v != regs[k[0]]["anel"][k[1]])
print(len(feats), "regiões | vértices ajustados para a divisa comum", compart)
