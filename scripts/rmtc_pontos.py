"""Pontos de ônibus oficiais da RMTC só de Goiânia (docs/data/transporte/pontos_onibus.json).

    python scripts/rmtc_coleta.py 1 12000      # consulta a RMTC ponto a ponto (número, endereço, coordenada, linhas)
    python scripts/rmtc_pontos.py              # filtra pelo limite do município e grava o arquivo do site

Fonte: www.rmtcgoiania.com.br (consulta de pontos de embarque e desembarque).
"""
import glob, json
from pathlib import Path
from shapely.geometry import Point, shape
from shapely.prepared import prep
RAIZ = Path(__file__).resolve().parent.parent
ter = json.loads((RAIZ / "docs/data/territorio.geojson").read_text(encoding="utf-8"))
lim = shape(next(f for f in ter["features"] if f["properties"].get("tipo") == "goiania")["geometry"]).buffer(0)
P = prep(lim.buffer(0.0003))  # ~30 m de tolerância na divisa
todos = {}
for f in glob.glob(str(RAIZ / "scripts/dados/rmtc/pontos_*.jsonl")):
    for l in open(f, encoding="utf-8"):
        p = json.loads(l)
        if p.get("erro") or p.get("lat") is None: continue
        todos[p["n"]] = p
dentro = [p for p in todos.values() if P.contains(Point(p["lng"], p["lat"]))]
dentro.sort(key=lambda p: p["n"])
saida = {"fonte": "RMTC Goiânia (www.rmtcgoiania.com.br), consulta de pontos de embarque e desembarque", "gerado_em": "2026-11-28",
         "total_rede": len(todos), "colunas": ["numero", "lon", "lat", "endereco", "linhas"],
         "pontos": [[p["n"], round(p["lng"], 6), round(p["lat"], 6), (p.get("end") or "").strip(), p.get("linhas") or []] for p in dentro]}
(RAIZ / "docs/data/transporte/pontos_onibus.json").write_text(json.dumps(saida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
sem = sum(1 for p in dentro if not p.get("linhas"))
print("rede", len(todos), "| em Goiânia", len(dentro), "| fora", len(todos) - len(dentro), "| sem linha", sem)
