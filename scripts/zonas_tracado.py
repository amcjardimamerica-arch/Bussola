"""Zonas eleitorais pelo traçado do titular (editor de divisas do sistema, 05/12/2026).

    python scripts/zonas_tracado.py scripts/dados/zonas_eleitorais_tracado_titular_2026-12-05.geojson
    python scripts/divisas_topologia.py     # pontos compartilhados entre zonas vizinhas

Recorta no limite do município e entrega os vãos residuais à zona vizinha de maior divisa (sem mudar o traçado).
"""
import json, sys
from pathlib import Path
from shapely.geometry import shape, mapping
from shapely.ops import unary_union
RAIZ = Path(__file__).resolve().parent.parent
n = json.load(open(sys.argv[1]))
ter = json.load(open(RAIZ / "docs/data/territorio.geojson"))
lim = shape(next(f for f in ter["features"] if f["properties"].get("tipo") == "goiania")["geometry"]).buffer(0)
gs = [shape(f["geometry"]).buffer(0).intersection(lim) for f in n["features"]]
vaos = lim.difference(unary_union(gs))
for v in getattr(vaos, "geoms", [vaos]):
    if v.is_empty or v.area == 0: continue
    k = max(range(len(gs)), key=lambda i: gs[i].buffer(1e-6).intersection(v.buffer(1e-6)).area)
    gs[k] = unary_union([gs[k], v]).buffer(0)
def so_areas(g):
    if g.geom_type in ("Polygon", "MultiPolygon"): return g
    return unary_union([p for p in getattr(g, "geoms", []) if p.geom_type in ("Polygon", "MultiPolygon")])
for f, g in zip(n["features"], gs): f["geometry"] = mapping(so_areas(g))
n["nota"] = "Zonas eleitorais de Goiânia: divisas traçadas pelo titular no editor do sistema (05/12/2026), recortadas no limite do município."
(RAIZ / "docs/data/zonas_eleitorais.geojson").write_text(json.dumps(n, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
u = unary_union(gs)
print("cobertura %", round(u.area / lim.area * 100, 4), "| sobreposicao km2", round(sum(gs[i].intersection(gs[j]).area for i in range(len(gs)) for j in range(i + 1, len(gs))) * 11800, 4))
