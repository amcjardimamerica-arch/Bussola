"""Rotas das linhas de ônibus da RMTC para o mapa (docs/data/transporte/linhas_onibus.json).

    python scripts/rmtc_linhas_coleta.py   # baixa o trajeto (KML de ida e volta) e os dados de cada linha no site da RMTC
    python scripts/rmtc_linhas.py [pasta_dos_kml]

Cada linha ganha uma "faixa" fixa de desenho, para as rotas correrem paralelas sem se sobrepor: as linhas mais longas
ficam mais ao centro da pista; nenhuma linha usa a mesma faixa de outra com quem divide trecho (≥ 200 m).
Cor: vermelho = entre terminais (dois ou mais terminais no nome oficial); amarelo = leva a um terminal; verde = nenhuma.
"""
import glob, json, math, re, sys
from pathlib import Path
from shapely.geometry import LineString
RAIZ = Path(__file__).resolve().parent.parent
PASTA = Path(sys.argv[1] if len(sys.argv) > 1 else "/home/claude/rmtc/kml")
info = {}
for l in open(RAIZ / "scripts/dados/rmtc/linhas.jsonl", encoding="utf-8"):
    d = json.loads(l); info[d["n"]] = d
def ler(arq):
    t = Path(arq).read_text(encoding="utf-8", errors="ignore")
    out = []
    for c in re.findall(r"<coordinates>(.*?)</coordinates>", t, flags=re.S):
        pts = [tuple(map(float, p.split(",")[:2])) for p in c.split() if p.count(",") >= 1]
        if len(pts) > 1: out.append(pts)
    return out
linhas = []
for n, d in sorted(info.items()):
    partes = []
    for s in ("ida", "volta"):
        f = PASTA / f"{n}{s}.kml"
        if f.exists():
            for pts in ler(f):
                g = LineString(pts).simplify(0.00003)
                if g.length > 0: partes.append([[round(x, 5), round(y, 5)] for x, y in g.coords])
    if not partes: continue
    nome = d.get("nome") or (d.get("info", {}).get("linha", {}) or {}).get("nome") or ""
    nt = len(re.findall(r"\bT\.\s|\bTerminal\b", nome))
    km = sum(LineString(p).length for p in partes) * 109
    li = (d.get("info", {}) or {}).get("linha", {}) or {}
    linhas.append({"n": n, "nome": nome, "tipo": li.get("tipo") or "", "classe": "terminais" if nt >= 2 else "alimenta" if nt == 1 else "sem", "km": round(km, 1), "p": partes})
# faixa de cada linha: coloração gulosa pelo compartilhamento de trechos (células de ~25 m)
def celulas(l):
    cs = set()
    for p in l["p"]:
        for (x1, y1), (x2, y2) in zip(p, p[1:]):
            passos = max(1, int(math.hypot(x2 - x1, y2 - y1) / 0.0002))
            for k in range(passos + 1):
                t = k / passos; cs.add((round((x1 + (x2 - x1) * t) / 0.00023), round((y1 + (y2 - y1) * t) / 0.00023)))
    return cs
cel = {l["n"]: celulas(l) for l in linhas}
ordem = sorted(linhas, key=lambda l: -l["km"])
faixa = {}
for l in ordem:
    usados = {faixa[o["n"]] for o in ordem if o["n"] in faixa and len(cel[l["n"]] & cel[o["n"]]) >= 8}
    k = 0
    while k in usados: k += 1
    faixa[l["n"]] = k
for l in linhas: l["faixa"] = faixa[l["n"]]
saida = {"fonte": "RMTC Goiânia (www.rmtcgoiania.com.br), trajetos oficiais de ida e volta de cada linha", "gerado_em": "2026-12-03", "linhas": linhas}
(RAIZ / "docs/data/transporte/linhas_onibus.json").write_text(json.dumps(saida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
from collections import Counter
print(len(linhas), "linhas |", Counter(l["classe"] for l in linhas), "| maior faixa", max(faixa.values()), "| tipos", Counter(l["tipo"] for l in linhas))
