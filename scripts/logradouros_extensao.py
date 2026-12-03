"""Extensão de cada logradouro de Goiânia (docs/data/logradouros_extensao.json), sem contar duas vezes as pistas paralelas.

    python scripts/logradouros_extensao.py /tmp/segs.json     # segmentos exportados do banco local (Feature_Base/7)

Método: cada segmento é percorrido em passos de ~4 m. Um passo é "repetido" quando já existe, do MESMO logradouro e de
OUTRO segmento, um passo contado que fica ao lado dele (entre 3 m e 45 m de distância lateral, a menos de 5 m ao longo
da via) e na mesma direção (paralelo) — é a outra pista de uma avenida de pista dupla. Passos repetidos não entram na
extensão; trechos em sequência (um depois do outro) continuam somando normalmente.
"""
import json, math, sys
from collections import defaultdict
from pathlib import Path
RAIZ = Path(__file__).resolve().parent.parent
d = json.load(open(sys.argv[1] if len(sys.argv) > 1 else "/tmp/segs.json"))
KX, KY, PASSO = 106600.0, 110600.0, 4.0
por = defaultdict(list)
for k, p in d["segs"]:
    por[str(k)].append([(x * KX, y * KY) for x, y in p])
saida = {}
for k, segs in por.items():
    bruto = 0.0
    amostras = []  # (x, y, dx, dy, i_seg, comprimento)
    for i, s in enumerate(sorted(segs, key=lambda s: -sum(math.dist(a, b) for a, b in zip(s, s[1:])))):
        for a, b in zip(s, s[1:]):
            L = math.dist(a, b)
            if L < 0.01: continue
            bruto += L
            n = max(1, round(L / PASSO)); dx, dy = (b[0] - a[0]) / L, (b[1] - a[1]) / L
            for j in range(n):
                t = (j + 0.5) / n
                amostras.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, dx, dy, i, L / n))
    grade = defaultdict(list); total = 0.0
    for x, y, dx, dy, i, c in amostras:
        gx, gy = int(x // 50), int(y // 50); repetido = False
        for ax in (gx - 1, gx, gx + 1):
            for ay in (gy - 1, gy, gy + 1):
                for qx, qy, qdx, qdy, qi in grade.get((ax, ay), ()):
                    if qi == i: continue
                    vx, vy = qx - x, qy - y
                    ao_longo, lateral = abs(vx * dx + vy * dy), abs(vx * dy - vy * dx)
                    if ao_longo < 5 and 3 < lateral < 45 and abs(dx * qdx + dy * qdy) > 0.85: repetido = True; break
                if repetido: break
            if repetido: break
        if not repetido:
            total += c; grade[(gx, gy)].append((x, y, dx, dy, i))
    saida[k] = [d["nomes"].get(k, ""), round(total), round(bruto), len(segs)]
(RAIZ / "docs/data/logradouros_extensao.json").write_text(json.dumps({"fonte": "Prefeitura de Goiânia (Mapa Fácil), segmentos de logradouro; extensão sem contar duas vezes as pistas paralelas",
    "colunas": ["nome", "extensao_m", "soma_dos_segmentos_m", "segmentos"], "logradouros": saida}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
dup = sorted(saida.items(), key=lambda kv: kv[1][2] - kv[1][1], reverse=True)[:8]
print(len(saida), "logradouros |", [(v[0], v[1], v[2]) for _, v in dup])
for nome in ("AV T 9", "AV T 63", "AV ANHANGUERA", "R C131A", "AV T 7"):
    print(nome, [(v[1], v[2], v[3]) for v in saida.values() if v[0] == nome][:2])
