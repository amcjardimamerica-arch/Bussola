"""Um registro por lote: cada empresa num lote só, nome próprio para cada lote e desenhos que não se sobrepõem.

Usado por banco_bairros.py. A importação do levantamento aceitava como lote o número da casa ou da sala ("LOTE 12;CASA 03"
virava "12; 3") e ligava a empresa ao primeiro; aqui vale a quadra e o lote escritos no endereço da Receita Federal.
"""
import collections, math, re
from shapely.geometry import Polygon
from shapely.strtree import STRtree

limpo = lambda x: str(x if x is not None else "").strip()
T = lambda x: limpo(x).upper()
Z = lambda s: re.sub(r"^0+(?=.)", "", s)


def partes(nome):
    """Lotes contidos num nome: "2-3;16-18" -> {2, 3, 16, 17, 18}."""
    s = set()
    for p in re.split(r"[;/,]", T(nome)):
        m = re.fullmatch(r"(\d+)-(\d+)", p.strip())
        if m and int(m[1]) < int(m[2]) < int(m[1]) + 40: s |= {str(n) for n in range(int(m[1]), int(m[2]) + 1)}
        elif p.strip(): s.add(Z(p.strip()))
    return s


def quadra_e_lotes(texto):
    """Quadra e lotes escritos no endereço da Receita, na ordem em que aparecem."""
    t = re.sub(r"(\d)\s+E\s+(?=\d)", r"\1/", T(texto)); t = re.sub(r"(\d)\s+A\s+(?=\d)", r"\1-", t)
    q = re.search(r"\bQ(?:UADRA|DRA|D)?[\s.:,;-]*0*(\d+(?:-?[A-Z](?![A-Z\d]))?)", t)
    l = re.search(r"\bL(?:OTES?|TE?S?)?[\s.:,;-]*(0*\d+(?:-?[A-Z](?![A-Z\d]))?(?:\s*[-/,]\s*0*\d+(?:[A-Z](?![A-Z\d]))?)*)", t)
    so, ls = lambda x: Z(re.sub(r"[\s-]", "", x)), []
    for p in re.split(r"[/,]", l[1]) if l else []:
        m = re.fullmatch(r"\s*0*(\d+)-0*(\d+)\s*", p)
        if m: ls += [str(n) for n in range(int(m[1]), int(m[2]) + 1)] if int(m[1]) < int(m[2]) < int(m[1]) + 40 else [m[1], m[2]]
        elif p.strip(): ls.append(so(p))
    return (so(q[1]) if q else None), ls


def uma_empresa_um_lote(d, npo, validacao=None, alvaras=None):
    """Liga cada CNPJ a um lote só e refaz, por lote e por unidade, o que dependia da ligação. npo: números prediais por lote.
    validacao (validar_cnpj.py): CNPJs que saem por não estarem ativos nos bairros e dados novos da Receita.
    alvaras: por lote, os CNAE do cadastro municipal de atividades."""
    lotes, c = d["lotes"], {x: i for i, x in enumerate(d["colunas_lote"])}
    te, ts = d["empresas"], d["empresas_sem_lote"]
    ke, ks = ({x: i for i, x in enumerate(t["colunas"])} for t in (te, ts))
    porq, idx = collections.defaultdict(list), collections.defaultdict(list)
    for i, l in enumerate(lotes): porq[T(l["q"])].append((i, partes(l["l"]))); idx[(d["bairros"][l["b"]], T(l["q"]), T(l["l"]))].append(i)

    area = lambda v: limpo(v[ke["Área do comércio"]])
    eram = collections.defaultdict(set)  # áreas que o lote tinha por causa das empresas ligadas na importação
    for e in te["linhas"]:
        v = e["v"]
        for i in [e["lote"]] + [i for p in limpo(v[ke["Lote"]]).split("; ") for i in idx.get((v[ke["Bairro"]], T(v[ke["Quadra"]]), T(p)), [])]: eram[i].add(area(v))
    kcn = collections.defaultdict(collections.Counter)
    for e in te["linhas"]: kcn[limpo(e["v"][ke["CNAE principal"]])][area(e["v"])] += 1
    comprova = collections.defaultdict(set)  # áreas que outra fonte sustenta: alvará, igrejas e escolas do levantamento, categoria do levantamento
    for i, l in enumerate(lotes):
        v = l["v"]; b = limpo(v[c["Base da classificação"]])
        comprova[i] |= {kcn[x].most_common(1)[0][0] for x in (alvaras or {}).get(i, ()) if x in kcn}
        comprova[i] |= {x.split(" > ")[0].strip() for x in re.split(r"[;|]", limpo(v[c["Categorias no levantamento (KML)"]]))}
        if "(igrejas)" in b: comprova[i].add("Igrejas e Entidades Religiosas")
        if "(escolas)" in b: comprova[i].add("Educação")
        if v[c["Google Maps (estabelecimentos)"]]: comprova[i] |= eram.get(i, set())  # o tipo do Google não está na mesma escala: fica como estava
    fora, novos, saiu = (validacao or {}).get("fora", {}), (validacao or {}).get("novos", {}), 0
    for t, k, linha in ((te, ke, lambda e: e["v"]), (ts, ks, lambda e: e)):
        antes = len(t["linhas"]); t["linhas"] = [e for e in t["linhas"] if linha(e)[k["CNPJ"]] not in fora]; saiu += antes - len(t["linhas"])
        for e in t["linhas"]:
            v, n = linha(e), novos.get(linha(e)[k["CNPJ"]], {})
            if t is te and n:
                velho, novo = ([limpo(g(x)) for x in ("Endereço na Receita", "Complemento")] for g in (lambda x: v[k[x]], lambda x: n.get(x, v[k[x]])))
                lugar = quadra_e_lotes(f"{novo[1]} ; {novo[0]}")
                if novo[0] != velho[0] or (lugar[0] and lugar != quadra_e_lotes(f"{velho[1]} ; {velho[0]}")):
                    e["lote"] = v[k["Quadra"]] = v[k["Lote"]] = None  # mudou de endereço: o lote antigo não vale mais
            for x, y in n.items(): v[k[x]] = y

    def pelo_endereco(v, k):
        q, ls = quadra_e_lotes(f"{limpo(v[k['Complemento']])} ; {limpo(v[k['Endereço na Receita']])}"); r = []
        if not q or not ls: return r
        daqui = [x for x in porq[q] if d["bairros"][lotes[x[0]]["b"]] == v[k["Bairro"]]] or porq[q]
        for corta in (False, True):  # "02E": o E é o começo da palavra seguinte
            for x in ls:
                for i, p in daqui:
                    if (re.sub("[A-Z]$", "", x) if corta else x) in p and i not in r: r.append(i)
            if r: return r
        return r

    def escolher(v, k, atual, cand):
        a = pelo_endereco(v, k); m = re.search(r",\s*0*(\d+)\s*$", limpo(v[k["Endereço na Receita"]])); tem = lambda i: m and int(m[1]) in npo.get(i, ())
        if len(a) == 1: return a[0]
        if len(cand) == 1 and atual in a: return atual
        for g in (a, cand if not a else []):
            n = [i for i in g if tem(i)]
            if n: return n[0]
        return next((i for i in a if i in cand), a[0] if a else atual)

    res, vistos, juntos = collections.Counter({"linhas de CNPJ não ativo retiradas": saiu}), {}, {}  # juntos: lote citado no endereço de empresa que ficou no lote vizinho
    novas, resto = [], []
    for e in te["linhas"]:
        v = e["v"]; cand = [i for p in limpo(v[ke["Lote"]]).split("; ") for i in idx.get((v[ke["Bairro"]], T(v[ke["Quadra"]]), T(p)), [])]
        i = escolher(v, ke, e["lote"], cand); res["com mais de um lote possível"] += len(cand) > 1; res["mudaram de lote"] += i != e["lote"]
        if v[ke["CNPJ"]] in vistos: res["repetidas retiradas"] += 1; continue  # o endereço leva as duas linhas ao mesmo lote
        vistos[v[ke["CNPJ"]]] = i
        if i is None: resto.append([v[ke[x]] for x in ts["colunas"]]); continue
        e["lote"] = i; novas.append(e)
        for j in pelo_endereco(v, ke): juntos.setdefault(j, i)
    for v in ts["linhas"]:
        if v[ks["CNPJ"]] in vistos: res["repetidas retiradas"] += 1; continue
        a = pelo_endereco(v, ks); vistos[v[ks["CNPJ"]]] = a[0] if a else None
        if not a: resto.append(v); continue
        i = a[0] if len(a) == 1 else escolher(v, ks, a[0], a); res["sem lote que ganharam lote"] += 1
        novas.append({"lote": i, "v": [v[ks[x]] if x in ks else None for x in te["colunas"]]}); novas[-1]["v"][ke["Como foi localizada"]] = "quadra e lote do endereço"
    te["linhas"], ts["linhas"] = novas, resto
    nome = lambda v: limpo(v[ke["Nome fantasia"]]) or limpo(v[ke["Razão social"]])
    por = collections.defaultdict(list)
    for e in novas:
        if e["lote"] is None: continue
        l = lotes[e["lote"]]; por[e["lote"]].append(e["v"])
        for x, y in (("Bairro", d["bairros"][l["b"]]), ("Quadra", l["q"]), ("Lote", l["l"])): e["v"][ke[x]] = y

    # unidades: só os CNPJs do próprio lote; o que mudou de lote entra na unidade do complemento, quando ela é uma só
    u = d["unidades"]; ku = {x: i for i, x in enumerate(u["colunas"])}; loc = {v[ke["CNPJ"]]: (i, v) for i, vs in por.items() for v in vs}
    TIPO = r"\b(AP|CASA|CS|SALA|SL|LOJA|LJ)[A-Z]*[\s.:-]*0*(\d+)(?!\d)"; eq = {"CS": "CASA", "SL": "SALA", "LJ": "LOJA"}
    def un(t): m = re.search(TIPO, T(t)); return m and (eq.get(m[1], m[1]), m[2])
    for i, us in u["por_lote"].items():
        i = int(i); dentro = set()
        for x in us:
            cn = [z.strip() for z in limpo(x[ku["CNPJs ativos"]]).split(";") if z.strip()]; fica = [z for z in cn if z in loc and loc[z][0] == i]
            res["retiradas da unidade de outro lote"] += len(cn) - len(fica); x[ku["CNPJs ativos"]] = fica; dentro |= set(fica)
        nomes = collections.Counter(un(x[0]) for x in us)
        for v in por.get(i, []):
            if v[ke["CNPJ"]] in dentro: continue
            a = un(v[ke["Complemento"]])
            if a and nomes[a] == 1: next(x for x in us if un(x[0]) == a)[ku["CNPJs ativos"]].append(v[ke["CNPJ"]]); res["postas na unidade do complemento"] += 1
        for x in us:
            fica = x[ku["CNPJs ativos"]]; x[ku["CNPJs ativos"]] = "; ".join(fica) or None; x[ku["Empresas"]] = "; ".join(nome(loc[z][1]) for z in fica) or None
            x[ku["Área do comércio"]] = "; ".join(dict.fromkeys(limpo(loc[z][1][ke["Área do comércio"]]) for z in fica if limpo(loc[z][1][ke["Área do comércio"]]))) or None

    for i, l in enumerate(lotes):
        v, vs = l["v"], por.get(i, []); antes = v[c["CNPJs ativos no lote"]] or 0
        v[c["CNPJs ativos no lote"]] = len(vs); v[c["Empresas (nome)"]] = "; ".join(dict.fromkeys(nome(x) for x in vs)) or None
        outras = [a for a in limpo(v[c["Todas as áreas no lote"]]).split("; ") if a and (a not in eram.get(i, ()) or a in comprova[i])]  # alvará, Google e levantamento
        conta = collections.Counter(area(x) for x in vs if area(x)); todas = list(dict.fromkeys([a for a, _ in conta.most_common()] + outras))
        if i in eram or vs:
            v[c["Todas as áreas no lote"]] = "; ".join(todas) or None
            if limpo(v[c["Área do comércio (principal)"]]) not in todas: v[c["Área do comércio (principal)"]] = todas[0] if todas else None
        st = limpo(v[c["Subtipo"]])
        if antes and not vs: v[c["Subtipo"]] = re.sub(r"(,| com)? (com )?CNPJ ativo( no endereço)?$", "", st).rstrip(",") or None
        elif vs and not antes and re.match(r"Residência(s no mesmo lote.*)?$", st): v[c["Subtipo"]] = st + (" com CNPJ ativo no endereço" if st == "Residência" else ", com CNPJ ativo")
    return por, juntos, dict(res)


def nomes_unicos(d):
    """Lotes de mesmo bairro, quadra e número (áreas sem número próprio) ganham (2), (3)… pela ordem do ID do Mapa Fácil."""
    kid = d["colunas_lote"].index("ID do lote (Mapa Fácil)"); g = collections.defaultdict(list); n = 0
    for l in d["lotes"]: g[(l["b"], T(l["q"]), T(l["l"]))].append(l)
    for ls in g.values():
        for j, l in enumerate(sorted(ls, key=lambda l: limpo(l["v"][kid]))):
            if j: l["l"] = f"{l['l'] or 's/n'} ({j + 1})"; n += 1
    chaves = {(l["b"], T(l["q"]), T(l["l"])) for l in d["lotes"]}
    assert len(chaves) == len(d["lotes"]), "ainda há lotes com o mesmo nome"
    return n


def _ler(a):
    x = y = 0; r = []
    for k in range(0, len(a), 2): x += a[k]; y += a[k + 1]; r.append((x, y))
    return r


def _gravar(pts):
    x = y = 0; r = []
    for a, b in pts: r += [round(a) - x, round(b) - y]; x, y = round(a), round(b)
    return r


def sobreposicoes(d, minimo=1.0):
    """Pares de lotes cujos desenhos se sobrepõem em mais de `minimo` m²."""
    m2 = (0.111320 * math.cos(math.radians(16.705))) * 0.110574  # m² por micrograu²
    pol = [Polygon(_ler(l["g"][0])).buffer(0) for l in d["lotes"]]; arv = STRtree(pol); r = []
    for i, p in enumerate(pol):
        for j in arv.query(p):
            if j > i:
                a = p.intersection(pol[int(j)]).area * m2
                if a > minimo: r.append((i, int(j), a))
    return r, pol


def aparar(d):
    """Tira do lote maior a faixa que invade o vizinho (abaixo de 0,1 m² é o arredondamento das coordenadas)."""
    pares, pol = sobreposicoes(d, 0.1)
    for i, j, _ in pares:
        maior, menor = (i, j) if pol[i].area >= pol[j].area else (j, i)
        novo = pol[maior].difference(pol[menor].buffer(0.5, join_style=2))
        if novo.geom_type == "MultiPolygon": novo = max(novo.geoms, key=lambda x: x.area)
        pol[maior] = novo; d["lotes"][maior]["g"][0] = _gravar(novo.exterior.coords)
    return len(pares)
