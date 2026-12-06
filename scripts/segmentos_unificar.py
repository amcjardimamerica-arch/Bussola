"""Segmentos de logradouro com as pistas duplas sem canteiro unificadas (docs/data/segmentos/…).

    python scripts/segmentos_unificar.py scripts/dados/segmentos_fb7.json

1. Para cada logradouro, mede a distância lateral entre as suas pistas paralelas (trechos do mesmo logradouro, na mesma
   direção, um ao lado do outro). Se a distância típica (mediana) é menor que 9,5 m, a via não tem canteiro central de
   verdade (ex.: Av. C-104 e C-233, no Jardim América): as duas pistas viram UMA linha, no meio delas. Com canteiro
   (T-9, T-63…), as duas pistas ficam.
2. Cada trecho de pista é levado para o meio da via (cada vértice vai até a metade do caminho para a outra pista); os
   trechos que ficam um em cima do outro viram um só (o que sobra guarda os ids dos dois, para a ficha).
3. Cruzamentos: a ponta de toda rua transversal que encostava numa das pistas é levada para a linha do meio — nenhum
   cruzamento é apagado; o pedacinho da transversal entre as duas pistas some (vira um ponto, o próprio cruzamento).
"""
import json, math, sys, gzip, statistics
from collections import defaultdict
from pathlib import Path
from shapely.geometry import LineString, Point
from shapely.strtree import STRtree
from shapely.ops import nearest_points
RAIZ = Path(__file__).resolve().parent.parent
d = json.load(open(sys.argv[1]))
KX, KY = 106600.0, 110600.0
def m(p): return [(x * KX, y * KY) for x, y in p]
def g(p): return [(round(x / KX, 7), round(y / KY, 7)) for x, y in p]
segs = []
for i, s in enumerate(d):
    a = s["a"]; partes = [LineString(m(p)) for p in s["p"] if len(p) > 1]
    if not partes: continue
    linha = max(partes, key=lambda l: l.length)
    segs.append({"i": i, "a": a, "l": linha, "outras": [p for p in partes if p is not linha], "log": a.get("id_log") or ("n:" + str(a.get("nm_log")))})
por_log = defaultdict(list)
for s in segs: por_log[s["log"]].append(s)
def lateral(a, b):
    """distâncias laterais de 3 pontos de a até b, só onde o pé da perpendicular cai dentro de b e a direção é a mesma"""
    out = []
    for f in (0.25, 0.5, 0.75):
        p = a.interpolate(f, normalized=True); t = b.project(p)
        if t <= 0.5 or t >= b.length - 0.5: continue
        q = b.interpolate(t); q2 = b.interpolate(min(b.length, t + 1)); q1 = b.interpolate(max(0, t - 1))
        pa = a.interpolate(min(a.length, a.project(p) + 1)); pa0 = a.interpolate(max(0, a.project(p) - 1))
        va = (pa.x - pa0.x, pa.y - pa0.y); vb = (q2.x - q1.x, q2.y - q1.y)
        na, nb = math.hypot(*va) or 1, math.hypot(*vb) or 1
        if abs((va[0] * vb[0] + va[1] * vb[1]) / (na * nb)) < 0.9: continue
        dd = p.distance(q)
        if dd > 0.5: out.append(dd)
    return out
unificar = set(); pares = defaultdict(list); medianas = {}
for log, lista in por_log.items():
    if len(lista) < 2: continue
    arv = STRtree([s["l"] for s in lista]); dist = []
    for k, s in enumerate(lista):
        for j in arv.query(s["l"].buffer(25)):
            j = int(j)
            if j == k: continue
            ds = lateral(s["l"], lista[j]["l"])
            if len(ds) >= 2 and max(ds) < 30: dist.append(statistics.median(ds)); pares[s["i"]].append(lista[j])
    if len(dist) >= 2:
        med = statistics.median(dist); medianas[log] = med
        if med < 9.5: unificar.add(log)
print("logradouros com pistas duplas", len(medianas), "| unificados (sem canteiro)", len(unificar))
# 2) pistas para o meio
centro = {}
for s in segs:
    if s["log"] not in unificar or not pares.get(s["i"]): continue
    outras = [o["l"] for o in pares[s["i"]]]
    novos = []
    for x, y in s["l"].coords:
        p = Point(x, y); melhor = min(outras, key=lambda o: o.distance(p))
        q = nearest_points(p, melhor)[1]
        novos.append(((x + q.x) / 2, (y + q.y) / 2) if p.distance(q) < 30 else (x, y))
    centro[s["i"]] = LineString(novos)
# trechos sobrepostos viram um só
removidos = {}; mantidos = []
cands = sorted(centro.items(), key=lambda kv: -kv[1].length)
arvc = []
for i, l in cands:
    coberto = None
    for j, lj in mantidos:
        if l.distance(lj) < 3 and l.intersection(lj.buffer(2.5)).length >= 0.6 * l.length: coberto = j; break
    if coberto is None: mantidos.append((i, l))
    else: removidos[i] = coberto
linha_final = dict(mantidos)
print("trechos levados ao meio", len(centro), "| mantidos", len(mantidos), "| absorvidos", len(removidos))
# 3) pontas das transversais
pistas_orig = [s["l"] for s in segs if s["i"] in centro]
idx_orig = STRtree(pistas_orig) if pistas_orig else None
centros_lista = [l for _, l in mantidos]; idx_c = STRtree(centros_lista) if centros_lista else None
saida = []; ajustadas = 0; sumiram = 0
ids_de = defaultdict(list)
for i, j in removidos.items(): ids_de[j].append(segs_i := i)
por_i = {s["i"]: s for s in segs}
for s in segs:
    i = s["i"]
    if i in removidos: continue
    if i in linha_final: geo = linha_final[i]
    else:
        geo = s["l"]
        if idx_c is not None and idx_orig is not None:
            cs = list(geo.coords); mudou = False
            for k in (0, len(cs) - 1):
                p = Point(cs[k])
                perto = [pistas_orig[int(j)] for j in idx_orig.query(p.buffer(1.5)) if pistas_orig[int(j)].distance(p) < 1.5]
                if not perto: continue
                cands_c = [centros_lista[int(j)] for j in idx_c.query(p.buffer(12))]
                if not cands_c: continue
                c = min(cands_c, key=lambda l: l.distance(p))
                if c.distance(p) < 12:
                    q = nearest_points(p, c)[1]; cs[k] = (q.x, q.y); mudou = True
            if mudou:
                ajustadas += 1
                if math.dist(cs[0], cs[-1]) < 2 and LineString(cs).length < 15: sumiram += 1; continue  # o pedaço entre as duas pistas
                geo = LineString(cs)
    a = dict(s["a"]); a["ids"] = [s["a"].get("id")] + [por_i[k]["a"].get("id") for k in ids_de.get(i, [])]
    saida.append({"a": a, "p": [g(geo.coords)] + [g(o.coords) for o in s["outras"]] if i not in linha_final else [g(geo.coords)]})
print("transversais com a ponta levada ao meio", ajustadas, "| pedaços entre pistas que viraram cruzamento", sumiram, "| segmentos no fim", len(saida))
camp = ["id", "id_log", "tp_log", "nm_log", "nm", "logbai", "in_pavim", "in_hie", "in_cant", "in_onibus", "ids"]
out = RAIZ / "docs/data/segmentos"; out.mkdir(parents=True, exist_ok=True)
with gzip.open(out / "segmentos.json.gz", "wt", encoding="utf-8") as f:
    json.dump({"fonte": "Prefeitura de Goiânia (Mapa Fácil, Feature_Base/7), com as pistas duplas sem canteiro unificadas em 06/12/2026",
               "campos": camp, "itens": [[[s["a"].get(c) for c in camp], s["p"]] for s in saida]}, f, ensure_ascii=False, separators=(",", ":"))
for nome in ("C 104", "C 233", "T 9", "T 63"):
    k = [lg for lg in medianas if any(str(s["a"].get("nm_log")).strip() == nome for s in por_log[lg])]
    print(nome, [(round(medianas[x], 1), x in unificar) for x in k])
