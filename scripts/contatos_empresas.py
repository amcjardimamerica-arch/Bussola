"""Contatos públicos das empresas e dos lotes dos dois bairros, cruzados por telefone, endereço e nome.

    python scripts/contatos_empresas.py <levantamento-completo.json> <validacao.json> <locais.json> <contatos.json>

<locais.json>: Overture Maps, tema places (páginas de empresas no Facebook e Instagram, Foursquare, Microsoft), em volta dos dois
bairros. Um local só é ligado quando há prova: o mesmo telefone da Receita, o mesmo endereço com nome parecido ou o mesmo nome
ao lado do lote. Sem empresa correspondente, entra no lote só se o endereço dele traz a quadra e o lote ou a rua e o número, ou se o
ponto cai dentro do lote e a rua e a quadra escritas são as do lote.
<contatos.json> tem telefones e e-mails: fica fora do repositório e entra em banco_bairros.py.
"""
import collections, json, math, re, sys
from pathlib import Path

from shapely.geometry import Point, Polygon
from shapely.strtree import STRtree

from lote_unico import _ler, partes, quadra_e_lotes
from validar_cnpj import N, RAIZ, bairro_de, fone, so

VAZIAS = set("LTDA ME EPP EIRELI SA S A MEI SLU CIA DE DA DO DAS DOS E EM O AS OS GOIANIA GO JARDIM AMERICA NOVA SUICA SETOR BUENO COMERCIO COMERCIAL SERVICOS SERVICO "
             "EMPREENDIMENTOS PRODUTOS LOJA GRUPO BRASIL CENTRO UNIDADE FILIAL CLINICA RESTAURANTE SALAO BELEZA ESCRITORIO ADVOCACIA CONSULTORIO ODONTOLOGIA STUDIO ESTUDIO "
             "AUTO CENTER BAR LANCHONETE PIZZARIA ACADEMIA CONTABILIDADE ENGENHARIA CONSTRUTORA IMOVEIS MODAS ESTETICA CONDOMINIO EDIFICIO RESIDENCIAL ED".split())
TIPO = r"^(AVENIDA|AV|RUA|R|ALAMEDA|AL|PRACA|PC|TRAVESSA|TV|VIA|RODOVIA|ROD)\b"
REDES, OUTROS, ZAP = "Site e redes", "Outros contatos do lote", "WhatsApp"
MAX_TEL = 4  # telefone repetido em mais empresas que isso é do contador: não identifica ninguém


def rua_numero(t):
    """"Av. T-11, 451 - Sl 3" -> ("T11", 451); sem número, None."""
    t = re.sub(r"[ªº°]", "", str(t or "")); m = re.match(r"\s*([^,\n]+?)\s*(?:,\s*(?:n[.ºo°]*\s*)?|\s+n[.ºo°]+\s*|\s+-\s+)0*(\d{1,5})\b", t, re.I) or re.match(r"\s*(\D+?[\s-]?\d{1,3}[A-Za-z]?)\s+0*(\d{2,5})\b", t)
    if not m: return None
    r = re.sub(TIPO, "", N(m[1])).strip(); r = re.sub(r"\bQ(D|UADRA)?\b.*", "", r).replace(" ", "")
    return (r, int(m[2])) if r and int(m[2]) else None


def rua_de(t):
    """Só a rua: "Rua C-209 Quadra 518, 7" e "R. C-209 - Sl 2" -> "C209"."""
    return re.sub(TIPO, "", N(re.split(r",|\s-\s|\bq(?:d|uadra)?\b|\bn[.º°]", re.sub(r"[ª]", "", str(t or "")).strip(), flags=re.I)[0])).replace(" ", "")


palavras = lambda n: {w for w in N(n).split() if w not in VAZIAS and len(w) > 1 and not w.isdigit()}


def parecido(a, b):
    """Nomes da mesma empresa: as palavras próprias de um estão no outro, ou são quase todas iguais."""
    x, y = palavras(a), palavras(b)
    if not x or not y: return False
    c = x & y; junto = lambda s: "".join(sorted(s))
    return bool(c) and (len(c) == min(len(x), len(y)) and sum(map(len, c)) >= 4 or len(c) / len(x | y) >= 0.6) or junto(x) == junto(y)


def do_link(x):
    """Número de um link do WhatsApp (wa.me/55…, api.whatsapp.com/send?phone=55…)."""
    m = re.search(r"(?:wa\.me/|whatsapp\.com/send/?\?(?:.*&)?phone=)(?:%2B|\+)?55(\d{2})(\d{8,9})\b", x, re.I)
    return fone(m[1], m[2]) if m else None


def main(completo, validacao, locais, saida):
    if RAIZ in Path(saida).resolve().parents: raise SystemExit("os contatos ficam fora do repositório")
    d, val = json.load(open(completo, encoding="utf-8")), json.load(open(validacao, encoding="utf-8")); c = {x: i for i, x in enumerate(d["colunas_lote"])}
    # depois de banco_bairros.py a ligação de cada empresa ao lote é a definitiva
    final = json.load(open(RAIZ / "scripts/dados/levantamento.json", encoding="utf-8")); kf = {x: i for i, x in enumerate(final["empresas"]["colunas"])}
    lote_de = {e["v"][kf["CNPJ"]]: e["lote"] for e in final["empresas"]["linhas"]}; cf = {x: i for i, x in enumerate(final["colunas_lote"])}
    emp = {}
    for tab, v_ in (("empresas", lambda e: e["v"]), ("empresas_sem_lote", lambda e: e)):
        for e in d[tab]["linhas"]:
            g = dict(zip(d[tab]["colunas"], v_(e)))
            if g["CNPJ"] not in val["fora"]: emp.setdefault(g["CNPJ"], {**g, **val["novos"].get(g["CNPJ"], {})})

    centro, por_quadra, por_rua = [], collections.defaultdict(list), collections.defaultdict(collections.Counter)
    for i, l in enumerate(final["lotes"]):
        x = y = 0; p = []; g = l["g"][0]
        for k in range(0, len(g), 2): x += g[k]; y += g[k + 1]; p.append((x / 1e6, y / 1e6))
        centro.append((sum(a for a, _ in p) / len(p), sum(b for _, b in p) / len(p))); por_quadra[N(l["q"]).replace(" ", "")].append((i, partes(l["l"])))
        r = rua_numero(f'{l["v"][cf["Endereço (cadastro)"]] or ""}'.split(",")[0] + ", 1")
        for n in re.findall(r"\d+", str(l["v"][cf["Números prediais"]] or "")) if r else []: por_rua[(r[0], int(n))][i] += 2
    tel_emp, rua_emp, lote_emp = (collections.defaultdict(set) for _ in range(3))
    for cn, g in emp.items():
        for t in re.split(r"; ?", g["Telefone"] or ""):
            if t: tel_emp[so(t)].add(cn)
        r = rua_numero(g["Endereço na Receita"])
        if r: rua_emp[r].add(cn)
        if r and cn in lote_de: por_rua[r][lote_de[cn]] += 1
        if cn in lote_de: lote_emp[lote_de[cn]].add(cn)
    ruas = collections.defaultdict(set)  # ruas de cada lote: a do cadastro e as do endereço das empresas dele
    for i, l in enumerate(final["lotes"]): ruas[i].add(rua_de(l["v"][cf["Endereço (cadastro)"]]))
    for cn, i in lote_de.items():
        if cn in emp: ruas[i].add(rua_de(emp[cn]["Endereço na Receita"]))
    pol = [Polygon(_ler(l["g"][0])).buffer(0) for l in final["lotes"]]; arv = STRtree(pol)
    numeros = lambda i: [int(n) for n in re.findall(r"\d+", str(final["lotes"][i]["v"][cf["Números prediais"]] or ""))]
    dist = lambda i, p: math.hypot((centro[i][0] - p[0]) * 106600, (centro[i][1] - p[1]) * 110600)
    celula = collections.defaultdict(list)
    for i, (x, y) in enumerate(centro): celula[(int(x * 1000), int(y * 1000))].append(i)
    nomes = lambda cn: [n for n in (emp[cn]["Nome fantasia"], emp[cn]["Razão social"]) if n]
    igual = lambda cn, nome: any(parecido(n, nome) for n in nomes(cn))

    res, sai_e, sai_l = collections.Counter(), {}, collections.defaultdict(list)
    for o in json.load(open(locais, encoding="utf-8")):
        nome = (o["names"] or {}).get("primary") or ""; p = (o["bbox"]["xmin"], o["bbox"]["ymin"]); a = ((o["addresses"] or [{}])[0] or {}).get("freeform") or ""
        fones = []
        for t in o["phones"] or []:
            n = re.sub(r"\D", "", t); n = n[2:] if n.startswith("55") and len(n) > 11 else n; f = fone(n[:2], n[2:])
            if f: fones.append(f)
            elif re.fullmatch(r"0?800\d{7}|[34]00\d{5}", n): fones.append(n)
        mails = [m.strip().lower() for m in o["emails"] or [] if re.fullmatch(r"[^@\s]+@[^@\s]+\.\w+", m.strip())]
        links = list(dict.fromkeys(x.strip() for x in (o["websites"] or []) + (o["socials"] or []) if re.match(r"https?://", x or "")))
        zaps = [z for z in map(do_link, links) if z]; fones = list(dict.fromkeys(zaps + fones))
        if not nome or not (fones or mails or links) or o.get("operating_status") == "permanently_closed": continue
        r = rua_numero(a); q, ls = quadra_e_lotes(a); perto = [i for dx in (-1, 0, 1) for dy in (-1, 0, 1) for i in celula[(int(p[0] * 1000) + dx, int(p[1] * 1000) + dy)] if dist(i, p) < 60]
        lote = None
        if q and ls:
            s = [i for i, ps in por_quadra[q] if set(ls) & ps and dist(i, p) < 700]; lote = s[0] if len(s) == 1 else None
        if lote is None and r and por_rua.get(r):
            (i, n), *resto = por_rua[r].most_common(2)
            if (not resto or n > resto[0][1]) and dist(i, p) < 700: lote = i
        ponto = None
        if lote is None and rua_de(a):
            pt = Point(p[0] * 1e6, p[1] * 1e6); i = next((int(j) for j in arv.query(pt) if pol[int(j)].contains(pt)), None)
            if i is not None and not N(final["lotes"][i]["l"]).startswith("AREA") and rua_de(a) in ruas[i] and (not q or q == N(final["lotes"][i]["q"]).replace(" ", "")):
                ns = numeros(i); perto_do_numero = not r or not ns or min(abs(r[1] - n) for n in ns) <= 30 or str(r[1]) in partes(final["lotes"][i]["l"])
                if perto_do_numero: ponto = i
        # a empresa
        achou, como = set(), ""
        mesmo_tel = {x for f in fones for x in tel_emp.get(so(f), ()) if len(tel_emp[so(f)]) <= MAX_TEL}
        for teste, motivo in ((lambda: {x for x in mesmo_tel if igual(x, nome)}, "telefone e nome"),
                              (lambda: {x for x in mesmo_tel if r and x in rua_emp.get(r, ()) or lote is not None and lote_de.get(x) == lote}, "telefone e endereço"),
                              (lambda: {x for x in (rua_emp.get(r, set()) if r else set()) | (lote_emp.get(lote, set()) if lote is not None else set()) if igual(x, nome)}, "endereço e nome"),
                              (lambda: {x for i in perto for x in lote_emp[i] if igual(x, nome)} if not r and not (q and ls) else set(), "nome ao lado do lote"),
                              (lambda: {x for i in perto for x in lote_emp[i] if igual(x, nome) and rua_de(emp[x]["Endereço na Receita"]) == rua_de(a)} if rua_de(a) else set(), "nome na mesma rua, ao lado do ponto")):
            achou = teste()
            if achou: como = motivo; break
        if len(achou) > 1:  # matriz e filiais ou nome antigo: fica a do próprio lote
            no = {x for x in achou if lote is not None and lote_de.get(x) == lote}; achou = no if len(no) == 1 else achou
        if len(achou) == 1:
            cn = achou.pop(); res["ligados a empresa: " + como] += 1; e = sai_e.setdefault(cn, {"fones": [], "mails": [], "links": [], "nomes": [], "zaps": []})
            for k, v in (("fones", fones), ("mails", mails), ("links", links), ("nomes", [nome]), ("zaps", zaps)): e[k] += [x for x in v if x not in e[k]]
        elif achou and lote is None: res["mais de uma empresa possível (fora)"] += 1
        elif lote is not None and (achou or o["confidence"] >= 0.5): res["ligados só ao lote"] += 1; sai_l[lote].append({"nome": nome, "fones": fones, "mails": mails, "links": links})
        elif ponto is not None and not achou and o["confidence"] >= 0.5: res["ligados só ao lote: ponto e rua"] += 1; sai_l[ponto].append({"nome": nome, "fones": fones, "mails": mails, "links": links, "como": "ponto e rua"})
        elif lote is not None: res["no lote, mas pouco confiáveis (fora)"] += 1
    kid = cf["ID do lote (Mapa Fácil)"]
    Path(saida).write_text(json.dumps({"empresas": sai_e, "lotes": {final["lotes"][i]["v"][kid]: v for i, v in sai_l.items()}}, ensure_ascii=False), encoding="utf-8")
    print(dict(res)); print("empresas", len(sai_e), "| lotes", len(sai_l))
    return emp, sai_e, sai_l, final


def juntar(d, contatos):
    """Põe os contatos nas tabelas do banco: todos os telefones e e-mails da empresa, site e redes, e os locais do lote sem empresa própria."""
    c, t, s = d["colunas_lote"], d["empresas"], d["empresas_sem_lote"]; n = collections.Counter()
    linhas = [(t["colunas"], e["v"]) for e in t["linhas"]] + [(s["colunas"], v) for v in s["linhas"]]
    for x in (t, s): x["colunas"] += [REDES, ZAP]
    vezes = collections.Counter(f for k, v in linhas for f in re.split(r"; ?", v[k.index("Telefone")] or "") if f)
    for k, v in linhas:
        g = contatos["empresas"].get(v[k.index("CNPJ")], {}); tel, mail = k.index("Telefone"), k.index("E-mail"); receita = [f for f in re.split(r"; ?", v[tel] or "") if f]
        juntos = list(dict.fromkeys([f for f in g.get("fones", []) if f in receita] + g.get("fones", []) + receita))  # o que a empresa publica vem primeiro
        juntos.sort(key=lambda f: vezes[f] > MAX_TEL); n["telefones novos"] += len(juntos) - len(receita); n["empresas que ganharam o primeiro telefone"] += bool(juntos and not receita)
        mails = list(dict.fromkeys(m.lower() for m in re.split(r"; ?", v[mail] or "") + g.get("mails", []) if m)); n["e-mails novos"] += len(mails) - bool(v[mail])
        v[tel], v[mail] = "; ".join(juntos) or None, "; ".join(mails) or None; v += ["; ".join(g.get("links", [])) or None, "; ".join(g.get("zaps", [])) or None]; n["empresas com WhatsApp publicado"] += bool(g.get("zaps")); n["empresas com site ou rede"] += bool(g.get("links"))
    lev = c.index("Telefones do levantamento"); c.append(OUTROS); kid = c.index("ID do lote (Mapa Fácil)")
    for l in d["lotes"]:
        if l["v"][lev]:  # mesmo formato das empresas; o que não é telefone fica como foi anotado
            ts = [(t.strip(), re.sub(r"\D", "", t)) for t in re.split(r"[;\n]", str(l["v"][lev])) if t.strip()]
            l["v"][lev] = "; ".join(dict.fromkeys(fone(x[:2], x[2:]) or t for t, x in ts)); n["telefones do levantamento conferidos"] += sum(bool(fone(x[:2], x[2:])) for _, x in ts); n["do levantamento sem correção possível"] += sum(not fone(x[:2], x[2:]) for _, x in ts)
        x = contatos["lotes"].get(l["v"][kid], []); l["v"].append("\n".join(" · ".join([re.sub(r"\s*[·\n]\s*", " ", o["nome"])] + o["fones"] + o["mails"] + o["links"]) for o in x) or None)
        n["locais postos no lote"] += len(x); n["lotes com esses locais"] += bool(x)
    return dict(n)


if __name__ == "__main__":
    main(*sys.argv[1:5])
