"""Banco leve (1.96.0): cópia dos arquivos do banco só com o que o mapa usa para desenhar.

Nos arquivos completos (docs/banco/dados), 80% a 90% do tamanho são atributos que só aparecem na ficha do imóvel. Para
desenhar, o sistema lê docs/banco/leve: mesma divisão em blocos, mesma geometria e mesmo número de registro, só com os
campos do símbolo, dos rótulos e das consultas do mapa. A ficha, a busca e os filtros continuam nos completos.

Rodar depois de montar_banco.py (ou de qualquer mudança em docs/banco/dados):  python scripts/banco_leve.py
"""
import gzip
import json
import re
import shutil
from pathlib import Path

BANCO = Path(__file__).resolve().parents[1] / "docs" / "banco"
MINIMO = 400_000       # bytes compactados: camadas menores já abrem rápido
GANHO = 0.6            # só vale se o leve tiver no máximo 60% do completo
# Campos pedidos pelas consultas do desenho (mapavetorial.js), além dos do símbolo e dos rótulos.
EXTRAS = {("Feature_Base", "0"): ["OBJECTID", "nm_lot"], ("Feature_Base", "1"): ["OBJECTID", "nm_qdr"],
          ("Feature_Base", "5"): ["objectid", "nm_npo"], ("Feature_Base", "7"): ["nm", "in_hie"], ("Feature_Base", "9"): ["OBJECTID"],
          ("Mapa_UsoDoSoloNew", "16"): ["OBJECTID"], ("Mapa_UsoDoSoloNew", "14"): ["objectid"]}


def campos_do_desenho(meta, campos):
    """A mesma regra de camposDoDesenhoBase (docs/js/banco-desenho.js)."""
    des = meta.get("drawingInfo") or {}
    ren = des.get("renderer") or {}
    textos = [ren.get(k) for k in ("field1", "field2", "field3", "field")]
    for rot in des.get("labelingInfo") or []:
        textos += [rot.get("labelExpression"), rot.get("where")]
    fichas = {t.lower() for t in re.findall(r"[A-Za-z_][\w.]*", " ".join(str(t) for t in textos if t))}
    return [c for c in campos if c.lower() in fichas or any(t.endswith("." + c.lower()) or c.lower().endswith("." + t) for t in fichas)]


def compactar(obj):
    return gzip.compress(json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), 9, mtime=0)


def main():
    arq = BANCO / "manifesto.json"
    man = json.loads(arq.read_text(encoding="utf-8"))
    shutil.rmtree(BANCO / "leve", ignore_errors=True)
    total = 0
    originais = {}         # camadas que são cópia de outra usam o arquivo da original, mas desenham com o próprio símbolo
    for S, serv in man["servicos"].items():
        for i, c in serv["camadas"].items():
            c.pop("leve", None)
            o = str(c.get("copia_de") or "")
            if o:
                originais.setdefault(tuple(o.split("/")) if "/" in o else (S, o), []).append((S, i))
    for S, serv in man["servicos"].items():
        for i, c in serv["camadas"].items():
            pasta = BANCO / "dados" / S / i
            if c.get("copia_de") or not c.get("geo") or not pasta.is_dir():
                continue
            if c.get("z") is None:
                arquivos = [pasta / "todos.json.gz"]
            else:
                arquivos = [*sorted((pasta / str(c["z"])).glob("*.json.gz")), pasta / "grandes.json.gz"]
                if c.get("zv") is not None:
                    arquivos += sorted((pasta / f"v{c['zv']}").glob("*.json.gz"))
            arquivos = [a for a in arquivos if a.is_file()]
            cheio = sum(a.stat().st_size for a in arquivos)
            if cheio < MINIMO:
                continue
            quer = set(EXTRAS.get((S, i), []))
            for s2, i2 in [(S, i), *originais.get((S, i), [])]:
                m = BANCO / "servicos" / s2 / f"{i2}.json"
                if m.is_file():
                    quer |= set(campos_do_desenho(json.loads(m.read_text(encoding="utf-8")), c["campos"] + (c.get("pessoais") or [])))
            if quer & set(c.get("pessoais") or []):
                continue
            campos = [x for x in c["campos"] if x in quer]
            pos = [c["campos"].index(x) for x in campos]
            saida = {}
            for a in arquivos:
                d = json.loads(gzip.decompress(a.read_bytes()))
                saida[a.relative_to(BANCO / "dados")] = compactar({"g": d["g"], "f": [[f[0], [f[1][p] for p in pos], f[2]] for f in d["f"]]})
            n = sum(len(b) for b in saida.values())
            if n > cheio * GANHO:
                print(f"  {S}/{i}: sem ganho ({cheio / 1e6:.1f} -> {n / 1e6:.1f} MB)")
                continue
            for rel, b in saida.items():
                (BANCO / "leve" / rel).parent.mkdir(parents=True, exist_ok=True)
                (BANCO / "leve" / rel).write_bytes(b)
            c["leve"] = campos
            total += n
            print(f"  {S}/{i} {c.get('nome', '')}: {cheio / 1e6:.1f} -> {n / 1e6:.1f} MB {campos}")
    arq.write_text(json.dumps(man, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"banco leve: {total / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
