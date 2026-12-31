"""Divisas de Subzona Fiscal (1.91.1): o servidor da Prefeitura entregou os 1.209 registros sem a geometria.

O cadastro é o mesmo de Divisas de Bairro (tabela Bai: mesmo OBJECTID e mesmo id_sis), então a área de cada registro
vem de lá. Uso: python scripts/subzona_fiscal.py
"""
import gzip
import json
from pathlib import Path

BANCO = Path(__file__).resolve().parents[1] / "docs" / "banco"


def ler(p):
    return json.loads(gzip.decompress(p.read_bytes()))


def main():
    alvo = BANCO / "dados/Mapa_Fiscalizacao/0/todos.json.gz"
    fiscal, bairros = ler(alvo), ler(BANCO / "dados/Feature_Base/2/todos.json.gz")
    por_id = {f[0]: f for f in bairros["f"]}
    i, j = fiscal["c"].index("SIGGOPROD.SIGGO.Bai.id_sis"), bairros["c"].index("id_sis")
    sem = []
    for f in fiscal["f"]:
        b = por_id.get(f[0])
        if b and b[1][j] == f[1][i]:
            f[2] = b[2]
        else:
            sem.append(f[0])
    alvo.write_bytes(gzip.compress(json.dumps(fiscal, ensure_ascii=False, separators=(",", ":")).encode(), 9, mtime=0))
    m = BANCO / "manifesto.json"
    texto = m.read_text(encoding="utf-8")
    man = json.loads(texto)
    man["servicos"]["Mapa_Fiscalizacao"]["camadas"]["0"]["bytes"] = alvo.stat().st_size
    m.write_text(json.dumps(man, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(len(fiscal["f"]) - len(sem), "com área;", "sem correspondência:", sem)


if __name__ == "__main__":
    main()
