"""Dados do pacote de pendências da 1.67 (05/12/2026) no formato do site (docs/data/...).

    python scripts/pendencias_dados.py <pasta dados do pacote>
"""
import json, sys
from pathlib import Path
from shapely.geometry import shape, mapping
RAIZ = Path(__file__).resolve().parent.parent
P = Path(sys.argv[1]); OUT = RAIZ / "docs/data"
def gravar(nome, obj): (OUT / nome).parent.mkdir(parents=True, exist_ok=True); (OUT / nome).write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
# 1) Classificação das áreas públicas (camada 4 de Feature_Base): objectid -> classe, esfera, serviço, nome
ap = json.load(open(P / "areas_publicas_classificacao.json"))
ES = {"municipal": "M", "estadual": "E", "federal": "F", "particular": "P"}
gravar("cadastro/areas_publicas_classes.json", {"fonte": "Pacote de pendências 1.67 (05/12/2026): classificação de cada área pública por cadastro e imagem de satélite",
  "colunas": ["classe", "esfera", "servico", "nome"],
  "areas": {str(a["objectid"]): [a["classe"][0], ES.get((a.get("esfera") or "").lower(), ""), a.get("servico") or "", a.get("nome") or ""] for a in ap}})
# 2) Parques que faltam na camada de Área Pública (desenhados como área verde)
pq = json.load(open(P / "parques_faltantes.geojson"))
feats = []
for f in pq["features"]:
    g = shape(f["geometry"]).simplify(0.00002, preserve_topology=True)
    feats.append({"type": "Feature", "properties": {k: f["properties"].get(k) for k in ("nome", "tipo", "situacao", "situacao_no_cadastro_de_parques", "fracao_coberta_pela_area_publica")}, "geometry": mapping(g)})
gravar("cadastro/parques_faltantes.geojson", {"type": "FeatureCollection", "fonte": "Mapa_MeioAmbiente camadas 11 e 12 (pacote de pendências 1.67)", "features": feats})
# 3) Vazios urbanos a tirar (sobre área pública)
vz = json.load(open(P / "vazios_urbanos_excluir.json"))
gravar("cadastro/vazios_urbanos_excluir.json", {"fonte": "Pacote de pendências 1.67: vazios com metade ou mais da área sobre área pública", "objectid": sorted({v["objectid"] for v in vz}), "id": sorted({v["id"] for v in vz if v.get("id")})})
# 4) Unidades Territoriais (Simplifica Goiânia), simplificadas
ut = json.load(open(P / "unidades_territoriais.geojson")); feats = []
chs = None
for f in ut["features"]:
    pr = f["properties"]; chs = chs or list(pr.keys())
    g = shape(f["geometry"]).simplify(0.00003, preserve_topology=True)
    if g.is_empty: continue
    feats.append({"type": "Feature", "properties": pr, "geometry": mapping(g)})
gravar("cadastro/unidades_territoriais.geojson", {"type": "FeatureCollection", "fonte": "Prefeitura de Goiânia, Mapa_Simplifica_Goiania_UsoDoSolo camada 3 (pacote de pendências 1.67)", "features": feats})
print("campos UT", chs)
# 5) Escolas e saúde particulares (só com coordenada no mapa; todas na ficha)
es = json.load(open(P / "escolas_particulares.json"))
gravar("servicos/escolas_particulares.json", {"fonte": "INEP: Censo Escolar 2024 e Catálogo de Escolas (pacote de pendências 1.67)", "itens": [e for e in es if e.get("lon")]})
sa = json.load(open(P / "saude_particular.json"))["estabelecimentos"]
gravar("servicos/saude_particular.json", {"fonte": "CNES/DATASUS, base de 11/06/2025 (pacote de pendências 1.67)",
  "itens": [s for s in sa if s.get("lon") and not s.get("desativado_no_cnes") and -16.9 < s["lat"] < -16.4]})
# 6) Esporte
ep = json.load(open(P / "esporte.json"))
gravar("servicos/esporte.json", {"fonte": "Geo360, imprensa e conferência em imagem (pacote de pendências 1.67)", "itens": [e for e in ep if e.get("lon")]})
# 7) Horários das linhas
gravar("transporte/linhas_horarios.json", {"fonte": "RMTC Goiânia, quadros de frequência por linha (pacote de pendências 1.67)", "linhas": {l["linha"]: l for l in json.load(open(P / "linhas_horarios.json"))}})
import collections
print("classes", collections.Counter(a["classe"] for a in ap), "| esferas", collections.Counter((a.get("esfera") or "-") for a in ap if a["classe"] == "equipamento"))
print("esporte grupos", collections.Counter(e["grupo"] for e in ep))
