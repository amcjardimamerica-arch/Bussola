"""Números prediais fora da sequência da rua (docs/data/cadastro/npo_invalidos.json).

    python scripts/npo_sequencia.py scripts/dados/npo_todos.json

Entrada: um registro por número predial — objectid, número, código do logradouro (cd_log), centro (lon, lat) e o lote
que o contém. Regra:
  1. A numeração de cada rua é a distância, em metros, do início da rua; números pares de um lado e ímpares do outro.
  2. Para cada número, os vizinhos da MESMA rua e do MESMO lado (paridade), num raio de 250 m, definem a sequência
     local: reta número × posição ao longo da rua (direção principal dos vizinhos). O número que se afasta da reta mais
     que max(80 m, 4 × desvio típico) está fora da sequência.
  3. Só é retirado o número que está num lote com MAIS DE UM número predial e está fora da sequência da sua rua.
     Lote de esquina: cada número é julgado na sequência da sua própria rua (cd_log), então os números das duas ruas
     ficam, desde que cada um siga a sua.
"""
import json, math, sys
from collections import defaultdict
from pathlib import Path
RAIZ = Path(__file__).resolve().parent.parent
d = json.load(open(sys.argv[1] if len(sys.argv) > 1 else RAIZ / "scripts/dados/npo_todos.json"))
KX, KY = 106600.0, 110600.0
reg = []
for oid, n, log, lon, lat, lote in d:
    try: v = int(''.join(ch for ch in n if ch.isdigit())[:6])
    except ValueError: v = None
    reg.append({"oid": oid, "n": n, "v": v, "log": log, "x": lon * KX, "y": lat * KY, "lote": lote})
por_lote = defaultdict(list)
for r in reg:
    if r["lote"] is not None: por_lote[r["lote"]].append(r)
multi = {k: v for k, v in por_lote.items() if len({x["n"] for x in v}) > 1}
alvos = [r for v in multi.values() for r in v]
grupos = defaultdict(list)
for r in reg:
    if r["v"] is not None and r["log"] is not None: grupos[(r["log"], r["v"] % 2)].append(r)
grades = {}
for k, lista in grupos.items():
    g = defaultdict(list)
    for r in lista: g[(int(r["x"] // 250), int(r["y"] // 250))].append(r)
    grades[k] = g
fora = []; motivo = {}
for r in alvos:
    if r["v"] is None or r["log"] is None: continue
    g = grades[(r["log"], r["v"] % 2)]; gx, gy = int(r["x"] // 250), int(r["y"] // 250)
    viz = [o for a in (gx - 1, gx, gx + 1) for b in (gy - 1, gy, gy + 1) for o in g.get((a, b), ()) if o is not r and math.hypot(o["x"] - r["x"], o["y"] - r["y"]) <= 250]
    # vizinhos do mesmo lote não contam (é justamente o que está em dúvida)
    viz = [o for o in viz if o["lote"] != r["lote"]]
    if len(viz) < 4: continue
    mx = sum(o["x"] for o in viz) / len(viz); my = sum(o["y"] for o in viz) / len(viz)
    sxx = sum((o["x"] - mx) ** 2 for o in viz); syy = sum((o["y"] - my) ** 2 for o in viz); sxy = sum((o["x"] - mx) * (o["y"] - my) for o in viz)
    ang = 0.5 * math.atan2(2 * sxy, sxx - syy); ux, uy = math.cos(ang), math.sin(ang)
    t = lambda o: (o["x"] - mx) * ux + (o["y"] - my) * uy
    xs = [t(o) for o in viz]; ys = [o["v"] for o in viz]; mt = sum(xs) / len(xs); mv = sum(ys) / len(ys)
    den = sum((a - mt) ** 2 for a in xs)
    if den < 1: continue
    bcoef = sum((a - mt) * (b - mv) for a, b in zip(xs, ys)) / den; a0 = mv - bcoef * mt
    res = sorted(abs(b - (a0 + bcoef * a)) for a, b in zip(xs, ys)); tip = res[len(res) // 2]
    esperado = a0 + bcoef * t(r); erro = abs(r["v"] - esperado)
    if erro > max(80, 4 * tip):  # 80 m: folga para curvas e lotes largos; só o claramente fora da sequência
        fora.append(r["oid"]); motivo[r["oid"]] = [r["n"], round(esperado)]
# segurança: não deixar um lote sem número — se todos os números de um lote saíram, mantém o mais coerente
saida = set(fora)
for k, v in multi.items():
    if all(x["oid"] in saida for x in v):
        melhor = min(v, key=lambda x: abs((x["v"] or 0) - motivo.get(x["oid"], [0, x["v"] or 0])[1]))
        saida.discard(melhor["oid"])
(RAIZ / "docs/data/cadastro/npo_invalidos.json").write_text(json.dumps({
  "fonte": "Análise da sequência da numeração predial (Feature_Base/5) por rua e lado, em 05/12/2026",
  "regra": "Retirado o número que está em lote com mais de um número e foge da sequência da sua rua e do seu lado (vizinhos a até 250 m)",
  "objectid": sorted(saida), "detalhe": {str(k): motivo[k] for k in sorted(saida)}}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print("números", len(reg), "| lotes com mais de um número", len(multi), "| números nesses lotes", len(alvos), "| retirados", len(saida))
esq = sum(1 for v in multi.values() if len({x["log"] for x in v}) > 1)
print("lotes de esquina (números de ruas diferentes)", esq)
ex = list(motivo.items())[:12]; print("exemplos (número, esperado):", ex)
