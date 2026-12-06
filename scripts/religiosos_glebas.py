"""Templos (Uso do Solo, Religioso) e glebas particulares (docs/data/cadastro/...), 06/12/2026.

    python scripts/religiosos_glebas.py /tmp/rg.json

- religiosos.json: um registro por imóvel religioso (contornos repetidos de várias inscrições viram um), com o centro,
  o contorno e os dados do cadastro imobiliário. A vertente (Católica, Evangélica, Espírita, Candomblé/Umbanda…) não
  existe no cadastro: começa "a classificar" e é escolhida na ficha do templo.
- vazios_urbanos_excluir.json ganha "glebas_objectid": glebas com metade ou mais da área sobre área pública (não são
  imóveis particulares e não entram em Vazios Urbanos).
"""
import json, sys
from pathlib import Path
from shapely.geometry import Polygon, MultiPolygon
from shapely.strtree import STRtree
RAIZ = Path(__file__).resolve().parent.parent
d = json.load(open(sys.argv[1]))
def poli(rings):
    ps = [Polygon(r) for r in (rings or []) if len(r) >= 4]
    g = MultiPolygon([p for p in ps if p.is_valid] or ps) if len(ps) > 1 else (ps[0] if ps else None)
    return g.buffer(0) if g is not None else None
vistos = {}; saida = []
for a, rings in d["religioso"]:
    g = poli(rings)
    if g is None or g.is_empty: continue
    k = tuple(round(v, 5) for v in g.bounds)
    if k in vistos: vistos[k]["inscricoes"].append(a.get("nrinscr")); continue
    c = g.representative_point()
    lim = lambda t: " ".join(str(t or "").split())
    reg = {"id": a.get("nrinscr"), "lon": round(c.x, 6), "lat": round(c.y, 6), "contorno": [[[round(x, 6), round(y, 6)] for x, y in (p.exterior.coords)] for p in (g.geoms if hasattr(g, "geoms") else [g])],
           "endereco": " ".join(x for x in [lim(a.get("nmlogradou")), lim(a.get("nrimovel"))] if x), "complemento": lim(a.get("incompl")),
           "quadra": lim(a.get("nrquadra")), "lote": lim(a.get("nrlote")), "bairro": lim(a.get("nmbairro")),
           "area_terreno_m2": a.get("areaterr"), "area_edificada_m2": a.get("areaedif"), "inscricoes": [a.get("nrinscr")], "vertente": "A classificar"}
    vistos[k] = reg; saida.append(reg)
(RAIZ / "docs/data/cadastro/religiosos.json").write_text(json.dumps({"fonte": "Prefeitura de Goiânia, Mapa_UsoDoSoloNew camada 5 (Religioso)", "itens": saida}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
areas = [poli(r) for _, r in d["areas"]]; areas = [a for a in areas if a is not None and not a.is_empty]
arv = STRtree(areas); fora = []
for a, rings in d["glebas"]:
    g = poli(rings)
    if g is None or g.is_empty or g.area == 0: continue
    sob = sum(g.intersection(areas[int(i)]).area for i in arv.query(g))
    if sob / g.area >= 0.5: fora.append(a.get("objectid") or a.get("OBJECTID"))
p = RAIZ / "docs/data/cadastro/vazios_urbanos_excluir.json"; v = json.load(open(p))
v["glebas_objectid"] = sorted({x for x in fora if x is not None})
v["fonte"] = v.get("fonte", "") + "; glebas com metade ou mais sobre área pública (06/12/2026)"
p.write_text(json.dumps(v, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print("religiosos únicos", len(saida), "| glebas", len(d["glebas"]), "| glebas sobre área pública (fora)", len(v["glebas_objectid"]))
