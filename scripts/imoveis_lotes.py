"""Leitura do banco local e classificação dos imóveis (Cadastro Imobiliário, 1.90)."""
import gzip, json
from pathlib import Path
RAIZ = Path(__file__).resolve().parent.parent
BANCO = RAIZ / "docs/banco"


def camada(S, i):
    """Feições únicas de uma camada do banco: (oid, atributos, anéis lon/lat)."""
    man = json.load(open(BANCO / "manifesto.json"))["servicos"][S]["camadas"][str(i)]
    if man.get("copia_de"):
        o = str(man["copia_de"]); s2, i2 = o.split("/") if "/" in o else (S, o)
        yield from camada(s2, i2); return
    p = BANCO / "dados" / S / str(i)
    arqs = [p / "todos.json.gz"] if man.get("z") is None else sorted((p / str(man["z"])).glob("*.json.gz")) + ([p / "grandes.json.gz"] if man.get("grandes") else [])
    vistos = set()
    for a in arqs:
        d = json.load(gzip.open(a))
        for oid, v, enc in d["f"]:
            if oid in vistos: continue
            vistos.add(oid)
            aneis = []
            for parte in enc or []:
                if not isinstance(parte, list): break
                x = y = 0; r = []
                for k in range(0, len(parte), 2):
                    x += parte[k]; y += parte[k + 1]; r.append((x / 1e6, y / 1e6))
                aneis.append(r)
            yield oid, dict(zip(man["campos"], v)), aneis


# ------------------------------------------------------------------------------------------------ classificação
VERDE = r"PRACA|PRAÇA|AREA VERDE|PARQ|BOSQUE|PLAY ?GROUND|JARDIM PUBLICO|PROTECAO AMBIENTAL|PRESERVACAO PERMANENTE|RESERVA ECOL|LAZER|ESPORTE|ESPORTIV|QUADRA|CAMPO|RECREACAO|PISTA|CICLOVIA|HORTA"
RELIG = r"IGREJA|TEMPLO|RELIGIOS|ARQUIDIOCESE|DIOCESE|PAROQUIA|CENTRO ESPIRITA|ASSEMBLEIA DE DEUS|MITRA"


def principal():
    import collections, re, unicodedata
    from shapely import make_valid
    from shapely.geometry import MultiPolygon, Point, Polygon
    from shapely.strtree import STRtree
    D = RAIZ / "docs/data"
    lim = lambda t: unicodedata.normalize("NFD", str(t or "")).encode("ascii", "ignore").decode().upper().strip()

    def poli(aneis):
        ps = [Polygon(r) for r in aneis if len(r) >= 4]
        if not ps: return None
        g = ps[0]
        for p in ps[1:]: g = make_valid(g).symmetric_difference(make_valid(p))
        return make_valid(g)

    def desdelta(g):
        out = []
        for a in g:
            x = y = 0; r = []
            for k in range(0, len(a), 2): x += a[k]; y += a[k + 1]; r.append((x / 1e6, y / 1e6))
            out.append(r)
        return out

    def delta(aneis):
        out = []
        for r in aneis:
            px = py = 0; v = []
            for x, y in r:
                X, Y = round(x * 1e6), round(y * 1e6); v += [X - px, Y - py]; px, py = X, Y
            out.append(v)
        return out

    def gravar(nome, obj):
        (D / "cadastro" / nome).write_bytes(gzip.compress(json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode(), 9, mtime=0))

    # ---- áreas e imóveis públicos: verde (sim/não) e esfera; sem instituições religiosas nem imóveis de particulares
    classes = json.load(open(D / "cadastro/areas_publicas_classes.json"))["areas"]
    templos = [(poli(t["contorno"])) for t in json.load(open(D / "cadastro/religiosos.json"))["itens"]]
    templos = [t for t in templos if t is not None and not t.is_empty]; arvT = STRtree(templos)
    itens, sai, cont, geoPub = [], collections.Counter(), collections.Counter(), []
    for oid, a, aneis in camada("Feature_Base", 4):
        c = classes.get(str(oid), ["o", "", "", ""])
        dest, uso = lim(a["nm_destin"]) + " " + lim(a["nm_grupo_d"]), lim(a["nm_uso"]) + " " + lim(a["nm_grupo_u"])
        temUso = lim(a["nm_uso"]) not in ("", "NONE")
        g = poli(aneis)
        if g is None or g.is_empty: sai["sem desenho"] += 1; continue
        construida = (a.get("area_edif") or 0) > 0 or c[0] == "e"
        ref = uso if temUso else dest
        verde = c[0] == "v" or (not construida and bool(re.search(VERDE, ref)) and not re.search(r"INVASAO|OCUPANTES|POSSE", uso))
        relig = bool(re.search(RELIG, ref)) or bool(re.search(RELIG, lim(a["nm_proprie"])))
        if not relig and c[0] != "v":
            relig = sum(g.intersection(templos[int(i)]).area for i in arvT.query(g)) / g.area >= 0.5
        if relig: sai["religioso"] += 1; continue
        esf = c[1] or str(a.get("cd_tipo") or "M")
        if esf == "P" and not verde: sai["particular"] += 1; continue
        if esf not in ("M", "E", "F"): esf = ""
        itens.append([oid, int(verde), esf, delta(aneis)]); cont[(verde, esf)] += 1; geoPub.append(g)
    for f in json.load(open(D / "cadastro/parques_faltantes.geojson"))["features"]:
        ps = [f["geometry"]["coordinates"]] if f["geometry"]["type"] == "Polygon" else f["geometry"]["coordinates"]
        esf = "E" if "ESTADUAL" in lim(f["properties"]["nome"]) else "M"
        for p in ps: itens.append([0, 1, esf, delta(p)]); geoPub.append(poli(p))
    gravar("areas_publicas.json.gz", {"fonte": "Feature_Base/4 (Área Pública), classificação das áreas e parques que faltavam; sem instituições religiosas",
                                     "colunas": ["objectid", "verde", "esfera", "aneis"], "areas": itens})
    print("áreas públicas", len(itens), dict(cont), "| saem", dict(sai))

    # ---- inscrições: há construção no lote? uso predominante de cada prédio
    constr, temInsc, usos, pav = {}, set(), collections.defaultdict(collections.Counter), collections.defaultdict(int)
    for i in (4, 5, 6):
        for _, a, _r in camada("Mapa_UsoDoSoloNew", i):
            k = str(a.get("nrinscr") or "")[:10]; temInsc.add(k)
            v = max(float(a.get("areaedif") or 0), float(a.get("areattedif") or 0))
            try: pav[k] = max(pav[k], int(float(a.get("nrpaviment") or 0)))
            except ValueError: pass
            if v > 0: constr[k] = max(v, constr.get(k, 0)); usos[k][str(a.get("uso"))] += 1
    fora = json.load(open(D / "cadastro/vazios_urbanos_excluir.json"))
    foraV = set(fora["objectid"])
    vaziosCi = {str(a.get("nrinscr") or "")[:10] for oid, a, _r in camada("Mapa_UsoDoSoloNew", 16) if oid not in foraV}

    # ---- condomínios: contorno oficial (2024-2025) e prédios do cadastro
    ed = json.load(open(D / "edificios.json"))["edificios"]; pr = json.load(open(D / "predios.json"))["predios"]
    predioCi, pontos = {}, []
    for e in ed + pr:
        t = "H" if e.get("uso") == "horizontal" else "V"
        if e.get("ci"): predioCi[str(e["ci"])] = t
        pontos.append((Point(e["c"]), t))
    # O cadastro oficial usa o sentido jurídico: "Horizontal" é o prédio dividido por andares (propriedade horizontal) e
    # "Vertical" é o condomínio de casas (Aldeia do Vale, Jardins…). Aqui vale o sentido comum, conferido pelos pavimentos.
    pontosLote = [(poli(r).representative_point(), str(a.get("ci") or "")) for _, a, r in camada("Feature_Base", 0) if r and len(r[0]) > 3]
    arvL, cond, clCond = STRtree([p[0] for p in pontosLote]), [], []
    condArq = json.load(open(D / "geo360/condominios.json"))
    for c in condArq["condominios"]:
        g = poli(desdelta(c["g"])); cl = ""
        if g is not None and not g.is_empty:
            cis = [pontosLote[int(i)][1] for i in arvL.query(g) if g.contains(pontosLote[int(i)][0])]
            pv = max([pav[x] for x in cis] or [0]); tem = any(predioCi.get(x) == "V" for x in cis); tp = c["tp"]
            if tp == "Horizontal": cl = "V"
            elif tp == "Vertical": cl = "V" if len(cis) <= 8 and (tem or pv >= 4) else "H"
            elif tp == "Horizontal fechado": cl = "H" if len(cis) > 8 or pv < 4 else "V"
            elif tp == "Vertical informal": cl = "V" if tem or pv >= 3 else "H"
            else: cl = "V" if len(cis) <= 8 and (tem or pv >= 3 or re.search(r"EDIFICIO|\bED\.|RESID|COND|COMERCIAL|OFFICE", lim(c["n"]))) else ""
            if cl: cond.append((g, cl))
        clCond.append(cl); c["cl"] = cl
    (D / "geo360/condominios.json").write_text(json.dumps(condArq, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    USO = {}
    for e in ed:
        u = usos.get(str(e.get("ci"))); nome = lim(e["n"])
        if u:
            r, c = u.get("1", 0), u.get("2", 0)
            t = r + c or 1
            USO[str(e["id"])] = "misto" if min(r, c) / t > 0.1 and min(r, c) >= 3 else "comercial" if c > r else "residencial"
        elif re.search(r"COMERCIAL|EMPRESARIAL|OFFICE|BUSINESS|CORPORATE|TRADE|CENTRO MEDICO|HOTEL", nome): USO[str(e["id"])] = "comercial"
    arvC, arvP, arvA = STRtree([c[0] for c in cond]), STRtree([p[0] for p in pontos]), STRtree(geoPub)

    lotes = {"V": [], "H": [], "Z": [], "P": [], "R": []}; n = 0
    for oid, a, aneis in camada("Feature_Base", 0):
        g = poli(aneis)
        if g is None or g.is_empty: continue
        n += 1; ci = str(a.get("ci") or ""); pt = g.representative_point()
        if any(geoPub[int(i)].contains(pt) for i in arvA.query(pt)): lotes["P"].append(oid); continue
        if any(templos[int(i)].contains(pt) for i in arvT.query(pt)): lotes["R"].append(oid); continue
        t = predioCi.get(ci) or next((pontos[int(i)][1] for i in arvP.query(g) if g.contains(pontos[int(i)][0])), None)
        if t != "V":
            tipos = {cond[int(i)][1] for i in arvC.query(pt) if cond[int(i)][0].contains(pt)}
            t = "V" if "V" in tipos else "H" if "H" in tipos else t
        vazio = ci not in constr and (ci in vaziosCi or ci in temInsc)
        if t and not (vazio and t == "H"): lotes[t].append(oid)
        elif vazio: lotes["Z"].append(oid)
    seq = lambda v: [b - a for a, b in zip([0] + sorted(v), sorted(v))]
    # glebas particulares sem construção (não têm lote): o contorno da própria gleba
    foraG = set(fora.get("glebas_objectid") or []); glebas = []
    for oid, a, aneis in camada("Mapa_UsoDoSoloNew", 14):
        if a.get("objectid") in foraG or oid in foraG: continue
        g = poli(aneis); pt = g.representative_point()
        if any(geoPub[int(i)].contains(pt) for i in arvA.query(pt)): continue
        glebas.append(delta(aneis))
    gravar("imoveis_lotes.json.gz", {"fonte": "Lotes (Feature_Base/0), inscrições do cadastro imobiliário, condomínios 2024-2025 e prédios",
        "classes": {"V": "condomínio vertical", "H": "condomínio horizontal", "Z": "vazio urbano (sem construção)", "P": "área pública", "R": "templo"},
        "lotes": {k: seq(v) for k, v in lotes.items()}, "glebas": glebas, "uso_predios": USO})
    print("lotes", n, {k: len(v) for k, v in lotes.items()}, "| casas e comércios", n - sum(map(len, lotes.values())), "| glebas", len(glebas), "| condomínios", collections.Counter(clCond), "| uso", collections.Counter(USO.values()))


if __name__ == "__main__":
    principal()
