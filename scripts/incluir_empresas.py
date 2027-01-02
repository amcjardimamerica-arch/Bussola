"""Empresas ativas do Jardim América e do Nova Suíça que estão na base da Receita Federal e ainda não estão no levantamento.

    python scripts/incluir_empresas.py <levantamento-completo.json> <pasta da Receita> <saida.json>

A pasta tem, da mesma competência, novas.json ({cnpj: linha de Estabelecimentos}), Empresas*.csv, Socios*.csv, Cnaes.csv e
Qualificacoes.csv (só as linhas procuradas bastam). Cada empresa entra com o lote escrito no endereço; sem quadra e lote, pela rua e
pelo número, quando um só lote tem aquele número; sem isso, fica na lista das sem lote. <saida.json> substitui o levantamento completo
nos passos seguintes e fica fora do repositório.
"""
import collections, csv, json, re, sys
from pathlib import Path

from contatos_empresas import rua_numero
from lote_unico import quadra_e_lotes
from validar_cnpj import GOIANIA, RAIZ, RESUMO, bairro_de, fone, junta, so

PORTE = {"01": "Microempresa", "03": "Empresa de pequeno porte", "05": "Demais"}


def ler(pasta, nome):
    for a in sorted(Path(pasta).glob(f"{nome}*.csv")): yield from csv.reader(open(a, encoding="latin1"), delimiter=";")


def main(completo, pasta, saida):
    if RAIZ in Path(saida).resolve().parents: raise SystemExit("o levantamento completo fica fora do repositório")
    d = json.load(open(completo, encoding="utf-8")); te, ts = d["empresas"], d["empresas_sem_lote"]; ke = {x: i for i, x in enumerate(te["colunas"])}
    tem = {so(e["v"][ke["CNPJ"]]) for e in te["linhas"]} | {so(v[ts["colunas"].index("CNPJ")]) for v in ts["linhas"]}
    novas = {c: r for c, r in json.load(open(Path(pasta) / "novas.json")).items() if c not in tem and r[5] == "02" and r[20] == GOIANIA and bairro_de(r[17])}
    base = {c[:8] for c in novas}; emp = {r[0]: r for r in ler(pasta, "Empresas") if r[0] in base}
    desc, qual = ({r[0]: r[1] for r in ler(pasta, n)} for n in ("Cnaes", "Qualificacoes")); socios = collections.defaultdict(list)
    for r in ler(pasta, "Socios"):
        if r[0] in base: socios[r[0]].append(f"{r[2].strip()} ({qual.get(r[4], 'Sócio')})")
    area, nome_cnae = collections.defaultdict(collections.Counter), {}
    for e in te["linhas"]:
        k = so(e["v"][ke["CNAE principal"]]); nome_cnae[k] = e["v"][ke["Descrição do CNAE"]]
        for n in (7, 5, 3, 2): area[k[:n]][e["v"][ke["Área do comércio"]]] += 1
    # lote pela rua e pelo número: só quando as fontes apontam um único lote
    f = json.load(open(RAIZ / "scripts/dados/levantamento.json", encoding="utf-8")); cf = {x: i for i, x in enumerate(f["colunas_lote"])}; kf = {x: i for i, x in enumerate(f["empresas"]["colunas"])}
    por_rua = collections.defaultdict(set)
    for i, l in enumerate(f["lotes"]):
        r = rua_numero(str(l["v"][cf["Endereço (cadastro)"]] or "").split(",")[0] + ", 1")
        for n in re.findall(r"\d+", str(l["v"][cf["Números prediais"]] or "")) if r else []: por_rua[(r[0], int(n))].add(i)
    for e in f["empresas"]["linhas"]:
        r = rua_numero(e["v"][kf["Endereço na Receita"]])
        if r and all(quadra_e_lotes(f'{e["v"][kf["Complemento"]]} ; {e["v"][kf["Endereço na Receita"]]}')): por_rua[r].add(e["lote"])
    cont, extra = collections.Counter(), {}
    for c, r in sorted(novas.items()):
        e = emp.get(c[:8])
        if not e: cont["sem razão social na base"] += 1; continue
        cn = f"{c[:2]}.{c[2:5]}.{c[5:8]}/{c[8:12]}-{c[12:]}"; razao, b = e[1].strip(), bairro_de(r[17])
        a = next((area[r[11][:n]].most_common(1)[0][0] for n in (7, 5, 3, 2) if area.get(r[11][:n])), "Outros")
        g = {"Bairro": b, "CNPJ": cn, "Razão social": razao, "Nome fantasia": r[4].strip() or None, "Matriz/filial": "Filial" if r[3] == "2" else "Matriz", "Área do comércio": a,
             "CNAE principal": r[11], "Descrição do CNAE": nome_cnae.get(r[11]) or desc.get(r[11]), "Início da atividade": f"{r[10][6:]}/{r[10][4:6]}/{r[10][:4]}", "Porte": PORTE.get(e[5]),
             "Endereço na Receita": junta(r[13], r[14]) + (f", {junta(r[15])}" if r[15] else ""), "Complemento": junta(r[16]) or None, "CEP": r[18],
             "Telefone": "; ".join(dict.fromkeys(x for x in (fone(r[21], r[22]), fone(r[23], r[24])) if x)) or None, "E-mail": r[27].strip().lower() or None, "No levantamento do usuário": "Não"}
        extra[so(cn)] = "; ".join(socios[c[:8]]) or (f"{razao} (Titular (Empresário (Individual)))" if e[2] == "2135" else None)
        cont[b] += 1; rn = rua_numero(g["Endereço na Receita"]); onde = por_rua.get(rn, set()) if rn else set()
        if all(quadra_e_lotes(f'{g["Complemento"]} ; {g["Endereço na Receita"]}')) or len(onde) != 1:
            ts["linhas"].append([g.get(x) for x in ts["colunas"]]); continue  # lote_unico.py põe no lote escrito no endereço
        i = next(iter(onde)); cont["lote pela rua e número"] += 1; l = d["lotes"][i]
        te["linhas"].append({"lote": i, "v": [{**g, "Quadra": l["q"], "Lote": l["l"], "Finalidade do lote": l["f"], "Como foi localizada": "logradouro e número"}.get(x) for x in te["colunas"]]})
    d["socios_novos"] = extra  # banco_bairros.py leva para o cofre
    x = json.loads(RESUMO.read_text(encoding="utf-8")); x["incluidos"] = len(extra); RESUMO.write_text(json.dumps(x, ensure_ascii=False, indent=1), encoding="utf-8")
    Path(saida).write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"); print(dict(cont), "| com sócios", sum(map(bool, extra.values())))


if __name__ == "__main__":
    main(*sys.argv[1:4])
