"""Leva ao banco da Bússola os cadastros dos lotes que esperam no Google Drive (scripts/cadastro-associacao.gs).

    python scripts/receber_cadastros.py receber   busca a fila e grava docs/data/bairros/cadastros/<login>.json
    python scripts/receber_cadastros.py limpar    espera o site publicar e manda o Drive apagar o que já está nele

Os registros chegam, são gravados e ficam cifrados: aqui nada é aberto. Por lote vale o registro mais recente.
A saída mostra só quantidades. Roda sozinho em .github/workflows/bussola-cadastros.yml.
"""
import json, re, sys, time, urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
DESTINO = RAIZ / "docs/data/bairros/cadastros"
SITE = "https://amcjardimamerica-arch.github.io/Bussola/data/bairros/cadastros/"
LOGIN = re.compile(r"[a-z0-9][a-z0-9._-]{0,79}")
EM = re.compile(r"\d{4}-\d\d-\d\dT[\d:.]{5,15}Z")
CIFRA = re.compile(r"[\w-]{20,49000}", re.ASCII)


def endereco() -> str:
    m = re.search(r"cadastroAssociacao: \{ url: '(https://script\.google\.com/[^']+)' \}", (RAIZ / "docs/js/config.js").read_text(encoding="utf-8"))
    if not m: raise SystemExit("config.js sem o endereço do Google Drive")
    return m[1]


def pedir(url: str):
    for vez in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"Cache-Control": "no-cache"}), timeout=90) as r: return json.loads(r.read())
        except Exception as e:  # noqa: BLE001 (rede ou página de erro do Google: tenta de novo)
            erro = type(e).__name__
            time.sleep(5 * (vez + 1))
    raise RuntimeError(f"sem resposta ({erro})")


def juntar(atual: dict | None, login: str, conta: dict) -> tuple[dict, int]:
    """Junta os registros novos de uma conta ao arquivo dela. Devolve o arquivo e quantos entraram."""
    arq = atual or {"v": 1, "login": login, "chave_cofre": "", "lotes": {}}
    if not arq.get("chave_cofre") and CIFRA.fullmatch(str(conta.get("chave_cofre") or "")): arq["chave_cofre"] = conta["chave_cofre"]
    n = 0
    for lote, r in (conta.get("lotes") or {}).items():
        em, c = str(r.get("em")), str(r.get("c"))
        if lote.count("|") != 2 or len(lote) > 120 or not EM.fullmatch(em) or not CIFRA.fullmatch(c): continue
        la = arq["lotes"].get(lote, {})  # mesma data e outro texto: o aparelho cifrou e enviou de novo o mesmo registro
        if em > la.get("em", "") or (em == la.get("em") and c != la["c"]): arq["lotes"][lote] = {"em": em, "c": c}; n += 1
    arq["lotes"] = dict(sorted(arq["lotes"].items()))
    return arq, n


def receber(contas: dict, destino: Path, ativos: set[str]) -> int:
    total = 0
    for login, conta in sorted(contas.items()):
        if not LOGIN.fullmatch(login) or login == "indice" or login not in ativos: continue
        arq = destino / f"{login}.json"
        atual = json.loads(arq.read_text(encoding="utf-8")) if arq.exists() else None
        tinha = bool(atual and atual.get("chave_cofre"))
        novo, n = juntar(atual, login, conta)
        n += bool(atual and not tinha and novo["chave_cofre"])  # só a chave para o cofre, que faltava
        if not n: continue
        destino.mkdir(parents=True, exist_ok=True)
        arq.write_text(json.dumps(novo, ensure_ascii=False, indent=0) + "\n", encoding="utf-8")
        total += n
    if total: (destino / "indice.json").write_text(json.dumps({"contas": sorted(p.stem for p in destino.glob("*.json") if p.stem != "indice")}) + "\n", encoding="utf-8")
    return total


def no_site() -> bool:
    """O site já entrega o que está no repositório?"""
    for p in DESTINO.glob("*.json"):
        try:
            if pedir(f"{SITE}{p.name}?t={time.time_ns()}") != json.loads(p.read_text(encoding="utf-8")): return False
        except RuntimeError: return False
    return True


if __name__ == "__main__":
    url = endereco()
    if sys.argv[1:] == ["receber"]:
        try: r = pedir(f"{url}?acao=fila")
        except RuntimeError as e: r = {"erro": str(e)}
        if "contas" not in r: print("Drive:", r.get("erro"), "; 0 na fila"); raise SystemExit  # script ainda não atualizado ou fora do ar: fica para a próxima
        ativos = {u["login"] for u in json.loads((RAIZ / "docs/acesso/usuarios.json").read_text(encoding="utf-8"))["usuarios"] if u.get("ativo", True)}
        print(receber(r["contas"], DESTINO, ativos), "novidades;", sum(len(c["lotes"]) for c in r["contas"].values()), "na fila")
    elif sys.argv[1:] == ["limpar"]:
        for _ in range(20):
            if no_site(): break
            time.sleep(15)
        else: raise SystemExit("o site ainda não publicou: o Drive fica como está até a próxima vez")
        r = pedir(f"{url}?acao=limpar")
        if r.get("erro"): raise SystemExit(r["erro"])
        print(r["apagados"], "linhas apagadas do Drive")
    else: raise SystemExit(__doc__)
