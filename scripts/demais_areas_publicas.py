"""Demais áreas públicas (docs/data/cadastro/demais_areas_publicas.json), 07/12/2026.

    python scripts/demais_areas_publicas.py /tmp/fb4.json

Das áreas públicas que não são praça/parque nem equipamento (classe "o" da classificação), ficam só as que NÃO são:
sistema viário ou circulação (canteiros, rotatórias, logradouros), praça ou área verde pela destinação, ou com
construção (área edificada > 0). São os lotes públicos vazios e as áreas institucionais ainda sem uso.
"""
import json, sys, collections
from pathlib import Path
RAIZ = Path(__file__).resolve().parent.parent
d = json.load(open(sys.argv[1])); cl = json.load(open(RAIZ / "docs/data/cadastro/areas_publicas_classes.json"))["areas"]
fica, motivo = [], collections.Counter()
for a, _ in d:
    if cl.get(str(a["objectid"]), ["?"])[0] != "o": continue
    dest, grupo, uso = (str(a.get(k) or "").strip().upper() for k in ("nm_destin", "nm_grupo_d", "nm_grupo_u"))
    if "VIARIO" in dest or "CIRCULACAO" in grupo or "CIRCULACAO" in uso: motivo["sistema viário / circulação"] += 1; continue
    if dest in ("PRACA", "AREA VERDE") or "AREAS VERDES" in grupo: motivo["praça ou área verde"] += 1; continue
    if (a.get("area_edif") or 0) > 0: motivo["com construção"] += 1; continue
    fica.append(a["objectid"])
(RAIZ / "docs/data/cadastro/demais_areas_publicas.json").write_text(json.dumps({"fonte": "Feature_Base/4 e classificação das áreas públicas (07/12/2026)",
  "regra": "áreas públicas sem praça/parque, sem equipamento, sem construção e que não são sistema viário", "objectid": sorted(fica)}, separators=(",", ":")), encoding="utf-8")
print("ficam", len(fica), "| saem", dict(motivo))
