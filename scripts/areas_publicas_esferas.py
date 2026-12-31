"""Áreas públicas por esfera e praças (docs/data/cadastro/areas_publicas_classes.json), 31/12/2026.

    python scripts/areas_publicas_esferas.py

Refaz a classe de cada área pública do cadastro (Feature_Base/4), a pedido do titular:
  v  praças, parques, áreas verdes e equipamentos de uso público que não são construção;
  e  imóvel ou construção pública (inclui as antigas "Demais áreas públicas", redistribuídas pela esfera);
  r  imóvel de instituição religiosa (fora do filtro: não é domínio do município);
  p  imóvel particular que consta do cadastro de áreas públicas (fora do filtro).
A esfera (M, E ou F) vale para v e e. A classificação original (pacote de 05/12/2026) fica na 5ª coluna.
Pode ser rodado de novo: parte sempre da classificação original.
"""
import collections, gzip, json, re, sys
from pathlib import Path
RAIZ = Path(__file__).resolve().parent.parent
ARQ = RAIZ / "docs/data/cadastro/areas_publicas_classes.json"
BANCO = RAIZ / "docs/banco"
RELIGIOSO = re.compile(r"IGREJA|TEMPLO|RELIGIOS|CULTO|CENTRO ESP[IÍ]RITA|ARQUIDIOCESE|PAROQUIA|MITRA |UMBANDISTA|IRMAS (FRANCISCANAS|DOMINICANAS)")
RELIGIOSO_USO = re.compile(r"IGREJA|TEMPLO|CULTO|CENTRO ESP[IÍ]RITA")
VERDE = re.compile(r"PRACA|AREA VERDE|PARQUE|PARQ\.|BOSQUE|MATA$|PLAY GROUND|LAZER|ESPORTE|RECREACAO|CAMPO DE FUTEBOL|QUADRA DE|ROTULA|ZPA|PRESERVACAO|PROTECAO PERMANENTE|REFLORESTADA|AREA LIVRE|JARDIM|FUNDO DE VALE")
# uso atual que indica ocupação ou construção: não é praça nem área verde aberta
OCUPADO = re.compile(r"INVASAO|PARTICULAR|POSSE|COMERCIO|INDUSTRIA|HABITACAO|ESCOLA|CRECHE|CMEI|CEI-|SAUDE|TERMINAL|POSTO|IGREJA|RESERVATORIO|MERCADO|CENTRO|PRESTACAO|ADMINISTRACAO|CLUBE|SISTEMA VIARIO|RUA E VIELA|FACULDADE|HOSPITAL|FUNPREV|ASSOCIACAO|LOTE$|CHACARA")
ABERTO = re.compile(r"PRACA|QUADRA DE ESPORTE|CAMPO DE FUTEBOL|FEIRA|LAZER|PARQUE|PLAY GROUND|ESPORTE/RECREACAO")
PUBLICO = re.compile(r"PREFEITURA|MUNICIPAL|ESTADO|ESTADUAL|UNI[AÃ]O|GOIANIAPREV|GOVERNO|SERVIDORES")


def feicoes(servico, camada):
    info = json.loads((BANCO / "manifesto.json").read_text("utf-8"))["servicos"][servico]["camadas"][str(camada)]
    vistos = {}
    for p in sorted((BANCO / "dados" / servico / str(camada)).rglob("*.json.gz")):
        for f in json.loads(gzip.open(p).read()).get("f", []):
            vistos.setdefault(f[0], f)
    return info["campos"], vistos.values()


def main():
    dados = json.loads(ARQ.read_text("utf-8"))
    orig = {k: (v[4] if len(v) > 4 else v[0] + v[1]) for k, v in dados["areas"].items()}
    campos, fs = feicoes("Feature_Base", 4)
    ix = {c: i for i, c in enumerate(campos)}
    conta, saida, muda, mapa = collections.Counter(), {}, collections.Counter(), []
    for f in fs:
        g = lambda c: re.sub(r"\s+", " ", str(f[1][ix[c]] or "")).strip().upper()
        oid = str(f[1][ix["objectid"]])
        velho = dados["areas"].get(oid, ["o", "", "", ""])
        o = orig.get(oid, "o"); cl0, esf0 = o[0], o[1:]
        dest, uso, dono, tipo, edif = g("nm_destin"), g("nm_uso"), g("nm_proprie"), g("cd_tipo"), (f[1][ix["area_edif"]] or 0) > 0
        privado = bool(dono) and dono not in ("VARIOS", "VARIOS LOTES") and not PUBLICO.search(dono)
        esf = esf0 if esf0 in ("E", "F") else tipo if tipo in ("E", "F") and cl0 != "e" else "E" if cl0 != "e" and re.search(r"ESTADO DE GOIAS|GOVERNO ESTADUAL|GOVERNO DO ESTADO", dono) and not privado else "F" if cl0 != "e" and re.match(r"UNI[AÃ]O", dono) else "M"
        servico = velho[2]
        religioso = RELIGIOSO_USO.search(uso) or (RELIGIOSO.search(dono) and not servico) or (g("nm_grupo_u") == "RELIGIOSO" and cl0 != "v") \
            or ((RELIGIOSO_USO.search(dest) or g("nm_grupo_d") == "RELIGIOSO") and cl0 != "v" and not servico)
        if religioso: cl = "r"
        elif cl0 == "v": cl = "v"
        elif esf0 == "P" or (tipo == "P" and privado) or (privado and uso in ("PARTICULAR", "COMERCIO", "INDUSTRIA")): cl, esf = "p", "P"
        elif cl0 == "o" and (VERDE.search(dest) or "AREAS VERDES" in g("nm_grupo_d") or VERDE.search(uso)) and not edif and not OCUPADO.search(uso): cl = "v"
        elif cl0 == "e" and ABERTO.search(uso) and not edif and not re.search(r"Educa|Sa[uú]de|Seguran|Assist|Admin", servico, re.I): cl = "v"
        else: cl = "e"
        conta[cl + esf] += 1; muda[f"{o} -> {cl}{esf}"] += 1
        if cl in "ve" and f[2]: mapa.append([cl + esf, int(oid), f[2]])
        saida[oid] = [cl, esf if cl in "vep" else "", servico, velho[3], o]
    dados.update(fonte=dados["fonte"].split(" | ")[0] + " | esferas e praças refeitas em 31/12/2026 (scripts/areas_publicas_esferas.py)",
                 colunas=["classe", "esfera", "servico", "nome", "classe_original"], areas=saida)
    ARQ.write_text(json.dumps(dados, ensure_ascii=False, separators=(",", ":")), "utf-8")
    # parques que faltam no cadastro de áreas públicas (o recorte já vem sem a parte coberta por ele)
    for i, f in enumerate(json.loads((ARQ.parent / "parques_faltantes.geojson").read_text("utf-8"))["features"]):
        partes = [f["geometry"]["coordinates"]] if f["geometry"]["type"] == "Polygon" else f["geometry"]["coordinates"]
        aneis = []
        for anel in (a for p in partes for a in p):
            cod, x, y = [], 0, 0
            for a, b in anel: X, Y = round(a * 1e6), round(b * 1e6); cod += [X - x, Y - y]; x, y = X, Y
            aneis.append(cod)
        mapa.append(["vE" if "ESTADUAL" in f["properties"]["nome"].upper() else "vM", -1 - i, aneis])
    with open(ARQ.parent / "areas_publicas_mapa.json.gz", "wb") as s, gzip.GzipFile(filename="", fileobj=s, mode="wb", compresslevel=9, mtime=0) as z:
        z.write(json.dumps({"colunas": ["classe e esfera", "objectid (negativo: parque que falta no cadastro)", "aneis em micrograus, em diferenças"], "areas": mapa}, separators=(",", ":")).encode())
    print(len(saida), dict(conta)); [print("  ", *x) for x in muda.most_common()]


if __name__ == "__main__":
    main()
