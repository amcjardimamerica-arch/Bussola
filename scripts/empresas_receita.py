"""CNPJ e quadro societário (QSA) das empresas ativas de Goiânia, em arquivos pequenos por nome (docs/data/empresas/).

    python scripts/empresas_receita.py <empresas_cnpj.json> <empresas_qsa.json>

Fonte: Receita Federal, Dados Abertos do CNPJ (competência 2026-11), pacote de pendências 1.67. Só estabelecimentos
ativos (o cadastro municipal de atividades econômicas é de quem está funcionando). Os arquivos são separados pelas duas
primeiras letras da razão social normalizada; a ficha da atividade econômica abre só o arquivo do nome procurado.
"""
import gzip, json, re, sys, unicodedata
from collections import defaultdict
from pathlib import Path
RAIZ = Path(__file__).resolve().parent.parent
SAIDA = RAIZ / "docs/data/empresas"; SAIDA.mkdir(parents=True, exist_ok=True)
FORMAS = r"\b(LTDA|ME|EPP|EIRELI|S\s?A|S/A|MEI|SOCIEDADE UNIPESSOAL|SLU|CIA|COMPANHIA)\b"
def norm(t):
    t = unicodedata.normalize("NFKD", str(t or "")).encode("ascii", "ignore").decode().upper()
    t = re.sub(FORMAS, " ", t); t = re.sub(r"[^A-Z0-9 ]", " ", t)
    return re.sub(r"\s+", " ", t).strip()
def chave(n): k = re.sub(r"[^A-Z0-9]", "", n)[:2]; return k if len(k) == 2 else "__"
cnpj_arq, qsa_arq = sys.argv[1], sys.argv[2]
campos = None; base_necessaria = set(); ativos = []
with open(cnpj_arq, encoding="utf-8") as f:
    for linha in f:
        linha = linha.strip().rstrip(",")
        if linha.startswith('"campos"'): campos = json.loads(linha.split(":", 1)[1].rstrip(","))
        if not linha.startswith('["'): continue
        r = json.loads(linha); d = dict(zip(campos, r))
        if d.get("situacao_cadastral") != "Ativa": continue
        ativos.append([d["cnpj"], d["razao_social"], d["nome_fantasia"], d["logradouro"], d["numero"], d["complemento"], d["bairro"], d["cep"], d["cnae_descricao"], d["matriz_ou_filial"], d["data_inicio_atividade"]])
        base_necessaria.add(d["cnpj"][:8])
print("ativos", len(ativos))
socios = {}; campos_q = None
with open(qsa_arq, encoding="utf-8") as f:
    for linha in f:
        linha = linha.strip().rstrip(",")
        if linha.startswith('"campos"'): campos_q = json.loads(linha.split(":", 1)[1].rstrip(","))
        if not linha.startswith('["'): continue
        r = json.loads(linha); d = dict(zip(campos_q, r))
        if d["cnpj_basico"] not in base_necessaria: continue
        socios[d["cnpj_basico"]] = "; ".join((f"{str(s[0]).strip()} ({str(s[1]).strip()})" if isinstance(s, list) else f"{s.get('nome','').strip()} ({s.get('qualificacao','').strip()})").replace(" ()", "") for s in (d.get("socios") or []))
print("qsa", len(socios))
grupos = defaultdict(list)
for a in ativos:
    n = norm(a[1]); grupos[chave(n)].append([n] + a + [socios.get(a[0][:8], "")])
for k, lista in grupos.items():
    with gzip.open(SAIDA / f"{k}.json.gz", "wt", encoding="utf-8") as g: json.dump(lista, g, ensure_ascii=False, separators=(",", ":"))
(SAIDA / "indice.json").write_text(json.dumps({"fonte": "Receita Federal, Dados Abertos do CNPJ, competência 2026-11 (estabelecimentos ativos de Goiânia) e quadro de sócios",
  "colunas": ["razao_normalizada", "cnpj", "razao_social", "nome_fantasia", "logradouro", "numero", "complemento", "bairro", "cep", "atividade", "matriz_ou_filial", "inicio_atividade", "qsa"],
  "arquivos": sorted(grupos)}, ensure_ascii=False), encoding="utf-8")
print("arquivos", len(grupos))
