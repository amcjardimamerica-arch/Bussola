"""Situação de cada CNPJ do Jardim América e do Nova Suíça na base mensal da Receita Federal.

    python scripts/validar_cnpj.py <levantamento-completo.json> <pasta com Estabelecimentos0..9.zip> <AAAA-MM> <validacao.json>

Os arquivos vêm dos Dados Abertos do CNPJ (arquivos.receitafederal.gov.br). Só fica no cadastro quem está ATIVO e continua
com endereço nos dois bairros. <validacao.json> traz também telefones e endereços novos: fica fora do repositório e entra em
banco_bairros.py. Aqui dentro fica só o resumo (scripts/dados/bairros/cnpj_validacao.json).
"""
import collections, csv, difflib, gzip, io, json, re, subprocess, sys, unicodedata
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
RESUMO = RAIZ / "scripts/dados/bairros/cnpj_validacao.json"
SITUACAO = {"01": "nula", "02": "ativa", "03": "suspensa", "04": "inapta", "08": "baixada"}
GOIANIA = "9373"
so = lambda s: re.sub(r"\W", "", str(s or ""))
N = lambda s: re.sub(r"[^A-Z0-9]+", " ", unicodedata.normalize("NFKD", str(s or "")).encode("ascii", "ignore").decode().upper()).strip()
junta = lambda *p: re.sub(r"\s+", " ", " ".join(x for x in p if x)).strip()


def bairro_de(t):
    """Bairro do levantamento, com as abreviações e os erros de digitação que a Receita traz (JD AMERICA, JARDIM AMRICA)."""
    t = re.sub(r"^(BRO|BAIRRO|SETOR|SET|ST|B) ", "", re.sub(r"\b(JD|J|JAR|JARD)\b", "JARDIM", N(t)))
    for nome in ("Jardim América", "Nova Suíça"):
        if N(nome) in t or difflib.SequenceMatcher(None, t, N(nome)).ratio() > 0.9: return nome


def fone(ddd, num):
    """(DD) número, com o nono dígito que a Receita ainda não grava nos celulares antigos. Vazio se não é telefone."""
    ddd, num = so(ddd).lstrip("0"), so(num)
    if len(num) == 8 and num[0] in "689" or len(num) == 8 and num[0] == "7" and num[:2] not in ("70", "77", "78", "79"): num = "9" + num
    if re.fullmatch(r"2\d{6}", num) and ddd == "62": num = "3" + num  # fixo de Goiânia de antes dos oito dígitos
    certo = re.fullmatch(r"[1-9][1-9]", ddd) and re.fullmatch(r"[2-57]\d{7}|9\d{8}", num) and len(set(num[-8:])) > 1
    return f"({ddd}) {num}" if certo else None


def ler(pasta, alvo):
    """Linhas dos estabelecimentos procurados, direto dos arquivos compactados."""
    lista = Path(pasta) / "procurados.txt"; lista.write_text("\n".join(sorted(alvo)))
    faltam = [n for n in range(10) if not (Path(pasta) / f"Estabelecimentos{n}.zip").exists()]
    if faltam: raise SystemExit(f"faltam arquivos da Receita: {faltam}")
    achados = {}
    for n in range(10):
        r = subprocess.run(["bash", "-c", """set -o pipefail; unzip -p "$1" | LC_ALL=C awk -F'";"' 'NR==FNR{a[$1]=1;next} (substr($1,2) $2 $3) in a' "$2" -""",
                            "_", str(Path(pasta) / f"Estabelecimentos{n}.zip"), str(lista)], capture_output=True, check=True)
        for x in csv.reader(io.StringIO(r.stdout.decode("latin1")), delimiter=";"): achados[x[0] + x[1] + x[2]] = x
        print(n, len(achados), flush=True)
    return achados


def limpar_indice():
    """Tira de docs/data/empresas (busca do CNPJ pelo nome) quem deixou de estar ativo."""
    sai = {so(c) for c, s in json.loads(RESUMO.read_text(encoding="utf-8"))["excluidos"].items() if "desde" in s}; n = 0
    for a in sorted((RAIZ / "docs/data/empresas").glob("*.json.gz")):
        x = json.loads(gzip.decompress(a.read_bytes())); y = [r for r in x if r[1] not in sai]; n += len(x) - len(y)
        if len(x) != len(y): a.write_bytes(gzip.compress(json.dumps(y, ensure_ascii=False, separators=(",", ":")).encode(), 9, mtime=0))
    print("retiradas do índice da cidade:", n)


def main(completo, pasta, mes, saida):
    if RAIZ in Path(saida).resolve().parents: raise SystemExit("a validação completa fica fora do repositório")
    d = json.load(open(completo, encoding="utf-8")); linhas, cnae = {}, collections.defaultdict(collections.Counter)
    for tab, v_ in (("empresas", lambda e: e["v"]), ("empresas_sem_lote", lambda e: e)):
        for e in d[tab]["linhas"]:
            g = dict(zip(d[tab]["colunas"], v_(e))); linhas.setdefault(so(g["CNPJ"]), g)
            cnae[so(g["CNAE principal"])][(g["Área do comércio"], g["Descrição do CNAE"])] += 1
    receita = ler(pasta, linhas); cont, sem, fora, novos = collections.Counter(), [], {}, {}
    for c, g in linhas.items():
        r = receita.get(c)
        if not r: sem.append(g["CNPJ"]); cont["sem registro na base"] += 1; continue
        sit = SITUACAO.get(r[5], r[5]); data = f"{r[6][6:]}/{r[6][4:6]}/{r[6][:4]}"
        if sit != "ativa": fora[g["CNPJ"]] = f"{sit} desde {data}"; cont[sit] += 1; continue
        cont["ativa"] += 1
        end = junta(r[13], r[14]) + (f", {junta(r[15])}" if r[15] else "")
        m = {}
        if (N(end), N(r[16]), r[18]) != (N(g["Endereço na Receita"]), N(g["Complemento"]), so(g["CEP"])):
            b = bairro_de(r[17])
            if r[20] != GOIANIA or not b: fora[g["CNPJ"]] = "ativa, com endereço novo fora dos dois bairros"; cont["mudou de bairro"] += 1; continue
            m |= {"Endereço na Receita": end, "Complemento": junta(r[16]) or None, "CEP": r[18]}
            if b: m["Bairro"] = b
            cont["endereço atualizado"] += 1
        if N(r[4]) != N(g["Nome fantasia"]): m["Nome fantasia"] = r[4].strip() or None; cont["nome fantasia atualizado"] += 1
        if r[11] != so(g["CNAE principal"]):
            a = cnae.get(r[11])
            m["CNAE principal"] = r[11]; cont["atividade atualizada"] += 1
            m["Área do comércio"], m["Descrição do CNAE"] = a.most_common(1)[0][0] if a else ("Outros", f"CNAE {r[11]}")
        tel = "; ".join(dict.fromkeys(x for x in (fone(r[21], r[22]), fone(r[23], r[24])) if x)) or None
        if tel != g["Telefone"]: m["Telefone"] = tel; cont["telefone atualizado"] += 1
        mail = r[27].strip().lower()  # ponto, hífen e sublinhado fazem diferença no e-mail
        if mail != str(g["E-mail"] or "").strip().lower(): m["E-mail"] = mail or None; cont["e-mail atualizado"] += 1
        if m: novos[g["CNPJ"]] = m
    Path(saida).write_text(json.dumps({"fora": fora, "novos": novos, "sem_registro": sem}, ensure_ascii=False), encoding="utf-8")
    RESUMO.write_text(json.dumps({"fonte": f"Receita Federal, Dados Abertos do CNPJ, competência {mes}", "conferidos": len(linhas), "contagem": dict(cont),
                                  "sem_registro": sem, "excluidos": dict(sorted(fora.items()))}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(dict(cont)); limpar_indice()


if __name__ == "__main__":
    main(*sys.argv[1:5])
