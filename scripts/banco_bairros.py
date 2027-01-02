"""Banco de dados do bairro: junta ao levantamento do Jardim América e do Nova Suíça o que os outros cadastros trazem de cada lote.

    python scripts/banco_bairros.py <levantamento-completo.json[.gz]> <pessoas.json> <validacao.json> <contatos.json>

Lê o levantamento completo, que fica fora do repositório. Grava aqui só a parte aberta (scripts/dados/levantamento.json, núcleo
e detalhes) e, em <pessoas.json>, também fora do repositório, os dados de pessoas: nomes, contatos e telefones do levantamento,
telefone, e-mail e sócios das empresas e a identificação de empresário individual. Esse arquivo vai para o cofre com
scripts/cofre_gravar.py e o sistema o junta às mesmas colunas quando o cofre está aberto (docs/js/cofre-bairros.js).
<validacao.json> vem de validar_cnpj.py (fora do repositório) e diz quais CNPJs saem por não estarem ativos.
<contatos.json> vem de contatos_empresas.py (fora do repositório): telefones, e-mails, sites e redes de cada empresa e lote.
O proprietário continua nos arquivos do cofre de cada camada.
"""
from __future__ import annotations

import collections
import gzip
import json
import re
import sys
from datetime import datetime, timezone

from pathlib import Path

from shapely import make_valid
from shapely.geometry import Point, Polygon
from shapely.strtree import STRtree

import contatos_empresas
import dividir_levantamento
import lote_unico
from imoveis_lotes import BANCO, RAIZ, camada

FONTE = RAIZ / "scripts/dados/levantamento.json"
FOTOS = RAIZ / "scripts/dados/bairros/foto_aerea_sem_cadastro.json"
COR_ABANDONADO = "#6D4C41"
NOVAS = ["Situação cadastral", "Ocupação provável", "CEP", "Números prediais", "Valor venal total (R$)", "Testada (m)", "Última alteração do cadastro",
         "Vagas de garagem", "Cartório", "Atividades no cadastro municipal", "Condomínio oficial (2024-2025)", "Foto aérea", "Base da situação"]
OCUPACAO = {"Residencial": "morador", "Condomínio residencial": "morador", "Condomínio horizontal (casas)": "morador", "Comercial": "comerciante",
            "Condomínio comercial": "comerciante", "Misto": "misto", "Condomínio misto": "misto"}
SOCIOS = "Sócios (Receita Federal)"
CAIXA = (-49.32, -16.75, -49.24, -16.67)  # em volta dos dois bairros
limpo = lambda v: str(v if v is not None else "").strip()
num = lambda v: float(v or 0)


DESOCUPADO = ("Lote vago", "Abandonado", "Não identificado")  # sem cadastro nenhum = terreno sem ocupação (regra de 02/01/2027)


def delta(aneis):
    out = []
    for r in aneis:
        r = r[:-1] if len(r) > 1 and r[0] == r[-1] else r
        px = py = 0; v = []
        for x, y in r:
            X, Y = round(x * 1e6), round(y * 1e6); v += [X - px, Y - py]; px, py = X, Y
        out.append(v)
    return out


def centro(aneis):
    return Polygon(aneis[0]).representative_point() if aneis and len(aneis[0]) >= 4 else None


def pontos(S, i):
    """Camada de pontos do banco: (oid, atributos, lon, lat)."""
    man = json.load(open(BANCO / "manifesto.json"))["servicos"][S]["camadas"][str(i)]; vistos = set()
    for a in sorted((BANCO / "dados" / S / str(i) / str(man["z"])).glob("*.json.gz")):
        for oid, v, e in json.load(gzip.open(a))["f"]:
            if oid in vistos or not e: continue
            vistos.add(oid); p = e if not isinstance(e[0], list) else e[0]
            yield oid, dict(zip(man["campos"], v)), p[0] / 1e6, p[1] / 1e6


def cadastro_por_ci(cis):
    por = collections.defaultdict(list)
    for g in {c[:5] for c in cis}:
        a = BANCO / f"dados/Feature_Base/3/ci/{g}.json.gz"
        if not a.exists(): continue
        d = json.load(gzip.open(a)); k = d["c"].index("ci")
        for _, v, *_ in d["f"]:
            if limpo(v[k]) in cis: por[limpo(v[k])].append(dict(zip(d["c"], v)))
    return por


def individual(razao, socios):
    """Empresário individual: a razão social é o nome da pessoa (às vezes com o CPF)."""
    return bool(re.search(r"\d{11}|\d\d\.\d{3}\.\d{3}", limpo(razao)) or re.search(r"Individual|Titular \(Empres", limpo(socios)))


def junto(t):
    """Nome em maiúsculas e com um espaço só, para comparar."""
    return " ".join(t.upper().split())


def separar(d):
    """Tira do levantamento os dados de pessoas e devolve-os à parte: lotes por índice, empresas por CNPJ, unidades por lote."""
    c = d["colunas_lote"]; p = {"v": 1, "gerado_em": d["gerado_em"], "lotes": {}, "empresas": {}, "unidades": {}}
    nomes = set()
    for tab, linha in (("empresas", lambda e: e["v"]), ("empresas_sem_lote", lambda e: e)):
        k = {x: i for i, x in enumerate(d[tab]["colunas"])}
        for e in d[tab]["linhas"]:
            v = linha(e); r, f, s = (limpo(v[k[x]]) for x in ("Razão social", "Nome fantasia", SOCIOS)); g = {}
            tirar = ["Telefone", "E-mail", contatos_empresas.REDES, SOCIOS] + [x for x in ("WhatsApp",) if x in k]  # WhatsApp: coluna opcional (1.108)
            if individual(r, s):
                tirar.append("Razão social"); nomes.add(r.upper())
                pr = {w for w in re.findall(r"[A-ZÀ-Ý]{3,}", r.upper())}
                if f and len(pr & set(re.findall(r"[A-ZÀ-Ý]{3,}", f.upper()))) >= 2: tirar.append("Nome fantasia"); nomes.add(f.upper())
            if "Nome fantasia" not in tirar and " " in f and junto(f) in {junto(re.sub(r"\(.*", "", t)) for t in re.split(r"[;\n]", s)}:  # fantasia = nome do sócio
                tirar.append("Nome fantasia"); nomes.add(f.upper())
            if "@" in f and "Nome fantasia" not in tirar: tirar.append("Nome fantasia"); nomes.add(f.upper())
            for x in tirar:
                if v[k[x]] not in (None, ""): g[x] = v[k[x]]; v[k[x]] = None
            if g: p["empresas"][v[k["CNPJ"]]] = g
    pessoa = lambda t: t.upper() in nomes or re.search(r"\d{11}|\d\d\.\d{3}\.\d{3}", t)
    def abertos(txt):
        ts = [t.strip() for t in str(txt).split(";")]
        return "; ".join(t for t in ts if t and not pessoa(t.split(" — ")[0].strip())) or None
    for i, l in enumerate(d["lotes"]):
        g, v = {}, l["v"]
        for x in ("Nomes no levantamento", "Contatos do levantamento", "Telefones do levantamento", contatos_empresas.OUTROS):
            if v[c.index(x)] not in (None, ""): g[x] = v[c.index(x)]; v[c.index(x)] = None
        for x in ("Empresas (nome)", "Atividades no cadastro municipal"):
            t = v[c.index(x)]; a = abertos(t) if t else t
            if a != t: g[x] = t; v[c.index(x)] = a
        if g: p["lotes"][str(i)] = g
    k = d["unidades"]["colunas"].index("Empresas")
    for i, us in d["unidades"]["por_lote"].items():
        for j, u in enumerate(us):
            a = abertos(u[k]) if u[k] else u[k]
            if a != u[k]: p["unidades"].setdefault(i, {})[str(j)] = u[k]; u[k] = a
    return p


def main(completo, saida_pessoas, validacao, contatos):
    for x in (completo, saida_pessoas, validacao, contatos):
        if RAIZ in Path(x).resolve().parents: raise SystemExit(f"{x}: os dados completos ficam fora do repositório")
    d = json.load((gzip.open if completo.endswith(".gz") else open)(completo, "rt", encoding="utf-8")); cols, lotes = d["colunas_lote"], d["lotes"]
    valida = json.load(open(validacao, encoding="utf-8"))
    base = [c for c in cols if c not in NOVAS]; kv = {c: i for i, c in enumerate(base)}
    for l in lotes: l["v"] = l["v"][:len(base)]
    ids = {limpo(l["v"][kv["ID do lote (Mapa Fácil)"]]): i for i, l in enumerate(lotes)}
    ciDe = [limpo(l["v"][kv["Inscrição do lote (CI)"]]) for l in lotes]
    rep = {c for c, n in collections.Counter(ciDe).items() if n > 1}

    # 1. desenho de cada lote pelo identificador: inscrição repetida trazia o contorno de outro lote
    oficial = {}
    for _, a, g in camada("Feature_Base", 0):
        if limpo(a["id"]) in ids: oficial[ids[limpo(a["id"])]] = (a, g)
    refeitos = 0
    for i, l in enumerate(lotes):
        novo = delta(oficial[i][1])
        if ciDe[i] in rep and novo != l["g"]: l["g"] = novo; refeitos += 1
    poli = [make_valid(Polygon(oficial[i][1][0])) for i in range(len(lotes))]; arv = STRtree(poli)
    def onde(p): return next((int(i) for i in arv.query(p) if poli[int(i)].contains(p)), None)
    perto = lambda x, y: CAIXA[0] < x < CAIXA[2] and CAIXA[1] < y < CAIXA[3]

    # 2. cadastros abertos de cada lote
    cis = set(ciDe); imob = cadastro_por_ci(cis); trib = collections.defaultdict(list)
    for _, a, _g in camada("Mapa_Tributario_Web", 0):
        if limpo(a["INSC_LOTES"]) in cis: trib[limpo(a["INSC_LOTES"])].append(a)
    fora = set(json.load(open(RAIZ / "docs/data/cadastro/npo_invalidos.json"))["objectid"]); npo = collections.defaultdict(set)
    for oid, a, g in camada("Feature_Base", 5):
        if oid in fora or not g or not perto(*g[0][0]): continue
        p = centro(g); i = onde(p) if p is not None else None
        if i is not None and a["nm_npo"]: npo[i].add(int(a["nm_npo"]))
    ativ, cnae = collections.defaultdict(set), collections.defaultdict(set)
    for _, a, x, y in pontos("Feature_Base", 9):
        if not perto(x, y): continue
        i = onde(Point(x, y))
        if i is not None: cnae[i].add(f'{int(num(a["CD_ATIV1"])):09d}'[:7]); ativ[i].add(f'{limpo(a["NM_FANT"]) or limpo(a["NM_SOCIAL"])} — {limpo(a["NM_ATIV1"])}')
    cond = {}
    for c in json.load(open(RAIZ / "docs/data/geo360/condominios.json"))["condominios"]:
        an = []
        for a in c["g"]:
            x = y = 0; r = []
            for k in range(0, len(a), 2): x += a[k]; y += a[k + 1]; r.append((x / 1e6, y / 1e6))
            an.append(r)
        if not perto(*an[0][0]): continue
        g = make_valid(Polygon(an[0]))
        for i in arv.query(g):
            if g.contains(poli[int(i)].representative_point()): cond[int(i)] = limpo(c["n"])

    # 2b. cada empresa num lote só; quem ficou sem a empresa que justificava a finalidade volta ao uso do IPTU
    por_lote, juntos, unico_res = lote_unico.uma_empresa_um_lote(d, npo, valida, cnae); mudou_fin = collections.Counter()
    for i, l in enumerate(lotes):
        v = l["v"]; b = [x.strip() for x in re.split(r"[,;] ", limpo(v[kv["Base da classificação"]])) if x.strip()]
        fica = [x for x in b if not x.startswith(("Receita Federal", "CNPJ de condomínio"))]
        if por_lote.get(i) or len(fica) == len(b): continue
        usos = {int(num(u["uso"])) for u in imob.get(ciDe[i], []) if ciDe[i] not in rep}
        if not fica and l["f"] != "Lote vago":
            novo = ("Misto", "Residência e comércio no mesmo lote") if usos >= {1, 2} else ("Residencial", "Residência") if 1 in usos else ("Comercial", "Comércio / serviços") if 2 in usos else None
            vago = not novo and imob.get(ciDe[i]) and not any(num(u["areattedif"]) or num(u["areaedif"]) for u in imob[ciDe[i]])
            if i in juntos: l_ = lotes[juntos[i]]; fica = [f"endereço de empresa do lote {l_['l']} (Receita Federal)"]
            elif novo or vago:
                if vago: novo = ("Lote vago", "Sem edificação no cadastro")
                mudou_fin[(l["f"], novo[0])] += l["f"] != novo[0]
                if l["f"].startswith("Condomínio"):  # o CNPJ do condomínio era de outro lote
                    d["unidades"]["por_lote"].pop(str(i), None); d["condominios"]["linhas"] = [r for r in d["condominios"]["linhas"] if r["lote"] != i]
                    for x in ("Tipo de condomínio", "Indícios de condomínio"): v[kv[x]] = None
                l["f"], v[kv["Subtipo"]] = novo; v[kv["Finalidade"]] = novo[0]; fica = ["cadastro imobiliário (não edificado)" if vago else "cadastro imobiliário (uso do IPTU)"]
            else: print("sem outra base:", i, l["q"], l["l"], l["f"]); fica = b
        v[kv["Base da classificação"]] = ", ".join(fica) or None
    print("empresas:", unico_res, "| finalidade:", dict(mudou_fin))
    print("desenhos com mais de 1 m² sobre o vizinho", len(lote_unico.sobreposicoes(d)[0]), "| aparados", [lote_unico.aparar(d) for _ in range(3)])

    # 3. situação de quem não tem cadastro nenhum, pela foto aérea
    fotos = json.load(open(FOTOS, encoding="utf-8")); cont = collections.Counter()
    for i, l in enumerate(lotes):
        v, ci = l["v"], ciDe[i]; idl = limpo(v[kv["ID do lote (Mapa Fácil)"]])
        unico = ci not in rep  # inscrição repetida (áreas sem cadastro próprio) não empresta dados de um lote a outro
        us = imob.get(ci, []) if unico else []; t0 = (trib.get(ci) or [{}])[0] if unico else {}
        foto = fotos["lotes"].get(idl)
        if foto:
            l["f"], v[kv["Subtipo"]] = {"A": ("Abandonado", "Sem cadastro e sem uso visível"), "N": ("Não identificado", "Sem dados suficientes"),
                                        "V": ("Lote vago", "Construção do cadastro demolida")}[foto[0]]
            v[kv["Finalidade"]] = l["f"]
            if foto[0] != "V": v[kv["Base da classificação"]] = None
            if t0 and not v[kv["Endereço (cadastro)"]]: v[kv["Endereço (cadastro)"]] = limpo(t0.get("LOGRADOURO")) or None
        com = not foto or foto[0] == "V"  # V: só tem o cadastro tributário, e a foto atual mostra o terreno limpo
        datas = [x for u in us for x in (limpo(u["dtultalter"]), limpo(u["dtrecadast"]), limpo(u["dtinclusao"])) if re.fullmatch(r"(19|20)\d{6}", x)]
        cep = re.sub(r"\D", "", limpo(t0.get("CEP")))
        extra = {
            "Situação cadastral": "Com cadastro" if com else "Sem cadastro",
            "Ocupação provável": OCUPACAO.get(l["f"]),
            "CEP": f"{cep[:5]}-{cep[5:]}" if len(cep) == 8 and cep != "00000000" else None,
            "Números prediais": ", ".join(map(str, sorted(npo[i]))) if i in npo else None,
            "Valor venal total (R$)": round(sum(num(u["vlvenal"]) for u in us), 2) or None,
            "Testada (m)": max([num(u["areatest"]) for u in us] or [0]) or None,
            "Última alteração do cadastro": f"{max(datas)[6:]}/{max(datas)[4:6]}/{max(datas)[:4]}" if datas else None,
            "Vagas de garagem": int(sum(num(u["nrvagascob"]) + num(u["nrvagasdes"]) for u in us)) or None,
            "Cartório": limpo(oficial[i][0].get("in_cart")) or None,
            "Atividades no cadastro municipal": "; ".join(sorted(ativ[i])) if i in ativ else None,
            "Condomínio oficial (2024-2025)": cond.get(i) or None,
            "Foto aérea": foto[1] if foto else None,
            "Base da situação": (f'{"só cadastro tributário" if com else "sem cadastro de imóvel, contribuinte ou empresa"}; {"foto aérea de" if len(foto) > 2 else "fotos aéreas de 2011, 2016 e"} {fotos["foto_atual"][8:]}/{fotos["foto_atual"][5:7]}/{fotos["foto_atual"][:4]}' if foto
                                 else v[kv["Base da classificação"]]),
        }
        v += [extra[c] for c in NOVAS]
        for c in NOVAS: cont[c] += extra[c] is not None
    d["colunas_lote"] = base + NOVAS

    # 4. finalidade nova e contagens
    n = collections.Counter(l["f"] for l in lotes)
    fins = [f for f in d["finalidades"] if f["nome"] != "Abandonado"] + [{"nome": "Abandonado", "cor": COR_ABANDONADO, "n": 0}]
    for f in fins: f["n"] = n[f["nome"]]
    d["finalidades"] = fins

    # 5. quadro societário (Receita Federal) em cada empresa
    qsa = {}
    alvo = {re.sub(r"\D", "", str(e["v"][d["empresas"]["colunas"].index("CNPJ")] or "")) for e in d["empresas"]["linhas"]}
    alvo |= {re.sub(r"\D", "", str(r[d["empresas_sem_lote"]["colunas"].index("CNPJ")] or "")) for r in d["empresas_sem_lote"]["linhas"]}
    for a in (RAIZ / "docs/data/empresas").glob("*.json.gz"):
        for r in json.load(gzip.open(a)):
            if r[1] in alvo and limpo(r[12]): qsa[r[1]] = limpo(r[12])
    qsa |= {k: v for k, v in d.pop("socios_novos", {}).items() if v}  # empresas de incluir_empresas.py
    for tab, linha in (("empresas", lambda e: e["v"]), ("empresas_sem_lote", lambda e: e)):
        c = d[tab]["colunas"]; k = c.index("CNPJ")
        if SOCIOS in c: ks = c.index(SOCIOS)
        else: ks = len(c); c.append(SOCIOS)
        for e in d[tab]["linhas"]:
            v = linha(e); v += [None] * (ks + 1 - len(v)); v[ks] = qsa.get(re.sub(r"\D", "", str(v[k] or "")))
    print("lotes com nome próprio", lote_unico.nomes_unicos(d))
    print("contatos:", contatos_empresas.juntar(d, json.load(open(contatos, encoding="utf-8"))))
    # lote sem contato de responsável (levantamento, empresa ativa ou estabelecimento no endereço): branco no mapa, com o tipo na ficha
    ce = d["empresas"]["colunas"]; meios = [ce.index(x) for x in ("Telefone", "E-mail", contatos_empresas.REDES)]; kv = {c: k for k, c in enumerate(d["colunas_lote"])}
    fala = {e["lote"] for e in d["empresas"]["linhas"] if any(e["v"][k] for k in meios)}; tem_emp = {e["lote"] for e in d["empresas"]["linhas"]}; conta = collections.Counter()
    for i, l in enumerate(lotes):
        if i in fala or l["v"][kv["Telefones do levantamento"]] or l["v"][kv[contatos_empresas.OUTROS]]: continue
        l["sc"] = 1
        if l["f"] in DESOCUPADO: continue  # sem ocupação: continua desocupado (preto)
        conta["brancos"] += 1; conta[l["f"]] += 1
        conta["só com nome"] += bool(i in tem_emp or l["v"][kv["Nomes no levantamento"]] or l["v"][kv["Contatos do levantamento"]] or (ciDe[i] not in rep and trib.get(ciDe[i])))
    print("sem contato de responsável:", dict(conta))
    d["gerado_em"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    pessoas = separar(d)
    Path(saida_pessoas).write_text(json.dumps(pessoas, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("para o cofre:", {k: len(v) for k, v in pessoas.items() if isinstance(v, dict)})
    FONTE.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    dividir_levantamento.main()
    print("desenhos refeitos", refeitos, "| empresas com sócios", len(qsa), "de", len(alvo), "|", dict(n)); print(dict(cont))


if __name__ == "__main__":
    main(*sys.argv[1:5])
