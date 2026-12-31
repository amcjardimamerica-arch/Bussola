"""Planta de Valores: contorno só onde a cor (o valor do m²) muda (1.90). docs/data/geo360/planta_divisas.json"""
import json, collections
from pathlib import Path
from shapely import make_valid
from shapely.geometry import Polygon
from shapely.ops import unary_union
RAIZ = Path(__file__).resolve().parent.parent
d = json.load(open(RAIZ / "docs/data/geo360/planta_valores.json")); por = collections.defaultdict(list)
def anel(a):
    x = y = 0; r = []
    for k in range(0, len(a), 2): x += a[k]; y += a[k + 1]; r.append((x / 1e6, y / 1e6))
    return r
for p in d["planta"]:
    v = next((x for x in reversed(p["v"]) if x), 0); g = None
    for a in p["g"]:
        q = make_valid(Polygon(anel(a))); g = q if g is None else g.symmetric_difference(q)
    por[v].append(g)
J = 4e-5  # ~4 m: fecha as frestas entre setores vizinhos da mesma cor
saida = []; antes = depois = 0
for v, gs in sorted(por.items()):
    u = unary_union([g.buffer(J, join_style="mitre") for g in gs]).buffer(-J, join_style="mitre").simplify(3e-6)
    antes += len(gs)
    for g in (u.geoms if hasattr(u, "geoms") else [u]):
        if g.geom_type != "Polygon" or g.area < 1e-8: continue
        depois += 1
        for r in [g.exterior, *[i for i in g.interiors if Polygon(i).area > 1e-8]]:
            px = py = 0; o = []
            for x, y in r.coords: X, Y = round(x * 1e6), round(y * 1e6); o += [X - px, Y - py]; px, py = X, Y
            saida.append(o)
(RAIZ / "docs/data/geo360/planta_divisas.json").write_text(json.dumps({"fonte": "Planta de Valores, setores vizinhos da mesma cor reunidos", "linhas": saida}, separators=(",", ":")), encoding="utf-8")
print(antes, "setores ->", depois, "manchas de cor;", len(saida), "linhas")
