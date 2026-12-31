"""Divisas da Planta de Valores por cor (docs/data/geo360/planta_divisas.json), 31/12/2026.

    python scripts/planta_valores_divisas.py     (precisa de shapely)

Junta as áreas vizinhas que têm a mesma cor (mesmo valor do m²) e guarda só o contorno do conjunto: a linha branca fina
aparece apenas onde a cor muda. A seleção de cada área, com os valores, continua usando planta_valores.json.
"""
import collections, json
from pathlib import Path
from shapely import make_valid
from shapely.geometry import Polygon
from shapely.ops import unary_union
D = Path(__file__).resolve().parent.parent / "docs/data/geo360"
FOLGA = 0.00004  # ~4 m: fecha as frestas (ruas e arredondamento) entre áreas vizinhas da mesma cor


def main():
    pv = json.loads((D / "planta_valores.json").read_text("utf-8"))["planta"]
    atual = lambda p: next((x for x in reversed(p["v"]) if x), 0)
    mx = max(map(atual, pv)); grupos = collections.defaultdict(list)
    def cor(v):  # a mesma conta de corValor (geo360.js)
        if not v: return "26,152,80"
        t = min(1, v / mx); a, b, k = ((26, 152, 80), (254, 224, 139), t / .5) if t < .5 else ((254, 224, 139), (215, 48, 39), (t - .5) / .5)
        return ",".join(str(int(x + (y - x) * k + .5)) for x, y in zip(a, b))
    for p in pv:
        g = None
        for a in p["g"]:
            x = y = 0; pts = []
            for i in range(0, len(a), 2): x += a[i]; y += a[i + 1]; pts.append((x / 1e6, y / 1e6))
            if len(pts) < 3: continue
            q = make_valid(Polygon(pts)); g = q if g is None else g.symmetric_difference(q)
        if g is not None: grupos[cor(atual(p))].append(g)
    saida, n = [], 0
    for c, gs in grupos.items():
        u = unary_union([g.buffer(FOLGA, join_style="mitre") for g in gs]).buffer(-FOLGA, join_style="mitre").simplify(0.000005)
        for g in getattr(u, "geoms", [u]):
            if g.geom_type != "Polygon": continue
            for r in [g.exterior, *g.interiors]:
                if Polygon(r).area < 2e-9: continue
                cod, x, y = [], 0, 0
                for a, b in r.coords: X, Y = round(a * 1e6), round(b * 1e6); cod += [X - x, Y - y]; x, y = X, Y
                saida.append(cod); n += len(r.coords)
    (D / "planta_divisas.json").write_text(json.dumps({"fonte": "planta_valores.json, áreas vizinhas da mesma cor reunidas (scripts/planta_valores_divisas.py)", "aneis": saida}, ensure_ascii=False, separators=(",", ":")), "utf-8")
    print(len(pv), "áreas;", len(grupos), "cores;", len(saida), "contornos;", n, "pontos")


if __name__ == "__main__":
    main()
