"""Classe de cada lote da cidade para "Imóveis Particulares" (Cadastro Imobiliário), 31/12/2026.

    python scripts/lotes_classes.py     (precisa de shapely; roda depois de areas_publicas_esferas.py)

Cruza os 399 mil lotes (Feature_Base/0) com o cadastro (Feature_Base/3), os prédios (edificios.json e predios.json),
os condomínios do Geo360, os templos e vazios do Uso do Solo e as áreas públicas. Gera:
  docs/data/cadastro/lotes_classes.bin.gz  um byte por OBJECTID do lote (posição = OBJECTID), com os sinais:
       1 casas e comércios     2 vazio urbano     4 condomínio horizontal     8 condomínio vertical residencial
      16 condomínio vertical comercial     32 instituição religiosa     64 imóvel público
  docs/data/cadastro/predios_uso.json      uso (residencial ou comercial) dos prédios que estavam indefinidos ou mistos
Regra do titular: mais de 5 inscrições de IPTU no mesmo lote é condomínio.
"""
import collections, gzip, json, re
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from shapely import STRtree, make_valid
from shapely.geometry import Point, Polygon
from shapely.ops import unary_union
RAIZ = Path(__file__).resolve().parent.parent
BANCO, DADOS = RAIZ / "docs/banco", RAIZ / "docs/data"
CASA, VAZIO, HORIZ, VRES, VCOM, RELIG, PUBLICO = 1, 2, 4, 8, 16, 32, 64
SERV = json.loads((BANCO / "manifesto.json").read_text("utf-8"))["servicos"]
s = lambda v: str(v if v is not None else "").strip()


def ler(p):
    d = json.loads(gzip.open(p).read())
    return d.get("f", []) if isinstance(d, dict) else []


def camada(servico, n, quer):
    """[(oid, [campos pedidos], geometria codificada)], sem repetir."""
    info = SERV[servico]["camadas"][str(n)]
    ix = [info["campos"].index(c) for c in quer]
    base = BANCO / "dados" / servico / str(n)
    arqs = [p for p in sorted(base.rglob("*.json.gz")) if "indice" not in str(p.relative_to(base))]
    vistos = {}
    with ProcessPoolExecutor(4) as ex:
        for fs in ex.map(ler, arqs, chunksize=25):
            for f in fs:
                if f[0] not in vistos: vistos[f[0]] = (f[0], [f[1][i] for i in ix], f[2])
    return list(vistos.values())


def aneis(cod):
    """Anéis em graus: micrograus em diferenças (mesmo formato do banco)."""
    out = []
    for anel in cod or []:
        x = y = 0; pts = []
        for i in range(0, len(anel) - 1, 2):
            x += anel[i]; y += anel[i + 1]; pts.append((x / 1e6, y / 1e6))
        out.append(pts)
    return out


def poligono(rs):
    ps = [Polygon(r) for r in rs if len(r) >= 4 or (len(r) == 3)]
    if not ps: return None
    if len(ps) == 1: return ps[0] if ps[0].is_valid else make_valid(ps[0])
    g = None  # par-ímpar, como o desenho
    for p in ps: p = p if p.is_valid else make_valid(p); g = p if g is None else g.symmetric_difference(p)
    return g


UNID_V = re.compile(r"^(AP|APT|APTO|APART|SALA|SL|SALAS|ESC|CONJ|HOT|FLAT|COB|KIT|QUIT)", re.I)
UNID_H = re.compile(r"^(CASA|CS|SOB|C)\b|^(CASA|SOBRADO|SOB)", re.I)
UNID_G = re.compile(r"^(BOX|BX|GAR|VAGA|DEP|ESCAN)", re.I)
NOME_COM = re.compile(r"COMERCIAL|EMPRESARIAL|BUSINESS|OFFICE|CENTER|CENTRO|HOTEL|TOWER|CORPORATE|MEDIC|SHOPPING|TRADE|GALERIA|HEALTH|FLAT|CLINIC", re.I)


def uso_do(us):
    """'C' ou 'R' pela maioria das unidades (sem garagens)."""
    c = collections.Counter(u[1] for u in us if not UNID_G.match(s(u[4])))
    return None if not (c[1] or c[2]) else "C" if c[2] > c[1] else "R"


def main():
    lotes = camada("Feature_Base", 0, ["ci", "nm_lot"])
    cad = collections.defaultdict(list)
    for _, v, _ in camada_cadastro(): cad[s(v[0])].append(v)
    geo = {o: poligono(aneis(g)) for o, _, g in lotes}
    ids = [o for o, g in geo.items() if g is not None and not g.is_empty]
    pontos = [geo[o].representative_point() for o in ids]
    arv_lotes = STRtree([geo[o] for o in ids]); arv_pts = STRtree(pontos)
    por_ci = collections.defaultdict(list)
    for o, v, _ in lotes: por_ci[s(v[0])].append(o)
    por_ci.pop("", None)
    cl = collections.defaultdict(int); conta = collections.Counter()

    # 1) prédios do sistema (volumes 3D): pelo cadastro do lote e pelo ponto do prédio
    ed = json.loads((DADOS / "edificios.json").read_text("utf-8"))["edificios"]
    pr = json.loads((DADOS / "predios.json").read_text("utf-8"))["predios"]
    usos = {}
    def lotes_do(e):
        alvo = {o for o in por_ci.get(s(e.get("ci")), []) if cad.get(s(e.get("ci")))}
        pt = Point(e["c"])
        return alvo | {ids[i] for i in arv_lotes.query(pt, predicate="intersects")}
    ci_do = {o: s(v[0]) for o, v, _ in lotes}
    for e in ed + pr:
        ls = lotes_do(e); u = e.get("uso") or ("residencial" if (e.get("a") or 0) > 0 else "indefinido")
        if u in ("indefinido", "misto"):
            us = [x for o in ls for x in cad.get(ci_do[o], [])]
            r = uso_do(us) or ("C" if NOME_COM.search(s(e.get("n"))) else "R")
            usos[f"{s(e.get('ci'))}|{e['c'][0]}|{e['c'][1]}"] = r
            u = "comercial" if r == "C" else "residencial"
        for o in ls: cl[o] |= HORIZ if u == "horizontal" else VCOM if u == "comercial" else VRES
    conta["prédios com lote"] = len(cl)

    # 2) mais de 5 inscrições no lote
    vert = VRES | VCOM
    for ci, us in cad.items():
        reais = [u for u in us if not UNID_G.match(s(u[4]))]
        if len(us) <= 5 or len(reais) < 2 or not any((u[2] or 0) > 0 for u in us): continue
        v = sum(bool(UNID_V.match(s(u[4]))) for u in reais); h = sum(bool(UNID_H.match(s(u[4]))) for u in reais)
        pav = max((u[3] or 0) for u in us)
        for o in por_ci.get(ci, []):
            if cl[o] & (vert | HORIZ): continue
            cl[o] |= HORIZ if h > v or (pav < 3 and not v) else VCOM if uso_do(us) == "C" else VRES
            conta["lotes por mais de 5 inscrições"] += 1

    # 3) condomínios do Geo360: os lotes que ficam dentro do limite oficial
    for c in json.loads((DADOS / "geo360/condominios.json").read_text("utf-8"))["condominios"]:
        g = poligono(aneis(c["g"]))
        if g is None or g.is_empty: continue
        dentro = [ids[i] for i in arv_pts.query(g, predicate="intersects")]
        us = [u for o in dentro for u in cad.get(ci_do[o], [])]
        v = sum(bool(UNID_V.match(s(u[4]))) for u in us); h = sum(bool(UNID_H.match(s(u[4]))) for u in us)
        vertical = c["tp"].startswith("Vertical") or (c["tp"] in ("Sem categoria", "Outro") and max([u[3] or 0 for u in us] or [0]) >= 3)
        if len(dentro) <= 8: vertical = v > h if (v or h) else vertical  # poucas glebas: as unidades (apartamento ou casa) decidem
        for o in dentro:
            if cl[o] & (vert | HORIZ): continue
            cl[o] |= HORIZ if not vertical else VCOM if uso_do(cad.get(ci_do[o], []) or us) == "C" else VRES
            conta["lotes por condomínio oficial"] += 1

    # 4) públicos: propriedade no cadastro (3 municipal, 4 estadual, 5 federal) ou dentro de área pública (praça ou imóvel)
    classes = json.loads((DADOS / "cadastro/areas_publicas_classes.json").read_text("utf-8"))["areas"]
    for o, ci in ci_do.items():
        us = cad.get(ci)
        if us and all(u[8] in (3, 4, 5) for u in us): cl[o] |= PUBLICO
    for o4, v, g in camada("Feature_Base", 4, ["objectid"]):
        if classes.get(str(v[0]), ["e"])[0] not in "ve": continue
        p = poligono(aneis(g))
        if p is None or p.is_empty: continue
        for i in arv_pts.query(p, predicate="intersects"): cl[ids[i]] |= PUBLICO

    # 5) religiosos (Uso do Solo 5) e a classe "r" das áreas públicas
    for _, v, g in camada("Mapa_UsoDoSoloNew", 5, ["ci"]):
        for o in por_ci.get(s(v[0]), []): cl[o] |= RELIG

    # 6) vazios urbanos: camada de vazios, sem os que estão sobre área pública e sem os que têm construção em outra inscrição
    fora = set(json.loads((DADOS / "cadastro/vazios_urbanos_excluir.json").read_text("utf-8"))["objectid"])
    vz = {s(v[0]) for o, v, _ in camada("Mapa_UsoDoSoloNew", 16, ["ci"]) if o not in fora}
    vz |= {ci for ci, us in cad.items() if all(u[7] == 2 and not (u[2] or 0) for u in us)}
    for ci in vz:
        us = cad.get(ci, [])
        if any(u[7] == 1 and (u[2] or 0) > 0 for u in us): continue  # tem unidade construída no lote
        for o in por_ci.get(ci, []):
            if cl[o] & (PUBLICO | RELIG | vert): conta["vazio descartado: " + ("público" if cl[o] & PUBLICO else "religioso" if cl[o] & RELIG else "prédio")] += 1; continue
            cl[o] |= VAZIO

    # 7) o que restou com inscrição no cadastro: casas e comércios
    for o, ci in ci_do.items():
        if not cl[o] and cad.get(ci): cl[o] = CASA

    tam = max(ci_do) + 1; b = bytearray(tam)
    for o, v in cl.items(): b[o] = v
    with open(DADOS / "cadastro/lotes_classes.bin.gz", "wb") as f, gzip.GzipFile(filename="", fileobj=f, mode="wb", compresslevel=9, mtime=0) as z: z.write(bytes(b))
    (DADOS / "cadastro/predios_uso.json").write_text(json.dumps({"fonte": "Maioria das inscrições do cadastro imobiliário em cada lote; sem cadastro, pelo nome do prédio (scripts/lotes_classes.py)",
        "chave": "ci|lon|lat do prédio em edificios.json ou predios.json", "usos": usos}, ensure_ascii=False, separators=(",", ":")), "utf-8")
    nomes = {CASA: "casas e comércios", VAZIO: "vazios", HORIZ: "cond. horizontal", VRES: "vertical residencial", VCOM: "vertical comercial", RELIG: "religioso", PUBLICO: "público"}
    print(len(lotes), "lotes;", {n: sum(1 for v in b if v & k) for k, n in nomes.items()}, "sem classe:", sum(1 for o in ci_do if not cl[o]))
    print(dict(conta), "usos resolvidos:", collections.Counter(usos.values()))


def camada_cadastro():
    # ci, uso, areaedif, nrpaviment, incompl, nmedificio, instatus, ocupacao, propriedad
    return camada("Feature_Base", 3, ["ci", "uso", "areaedif", "nrpaviment", "incompl", "nmedificio", "instatus", "ocupacao", "propriedad"])


if __name__ == "__main__":
    main()
