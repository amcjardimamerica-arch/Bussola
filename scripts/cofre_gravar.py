"""Cifra um JSON para o cofre com o código de gravação (docs/js/cofre-chave.js), sem precisar da senha.

    python scripts/cofre_gravar.py <codigo ou acesso/cofre-bairros.json> <entrada.json> <saida.cofre>

Só quem abre o cofre com a senha, no sistema, consegue ler o arquivo gerado.
"""
import base64, gzip, json, os, sys
from pathlib import Path

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF


def cifrar(codigo: str, dados) -> bytes:
    versao, pub, _ = codigo.strip().split(".")
    if versao != "BUSSOLA1": raise ValueError("código de gravação desconhecido")
    destino = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), base64.urlsafe_b64decode(pub + "=" * (-len(pub) % 4)))
    envio = ec.generate_private_key(ec.SECP256R1())
    p = envio.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    chave = HKDF(hashes.SHA256(), 32, p, b"bussola-cofre-bairros").derive(envio.exchange(ec.ECDH(), destino))
    iv = os.urandom(12)
    claro = gzip.compress(json.dumps(dados, ensure_ascii=False, separators=(",", ":")).encode(), 9, mtime=0)
    return p + iv + AESGCM(chave).encrypt(iv, claro, None)


if __name__ == "__main__":
    cod, entrada, saida = sys.argv[1:4]
    if cod.endswith(".json"): cod = json.loads(Path(cod).read_text(encoding="utf-8"))["codigo"]
    Path(saida).write_bytes(cifrar(cod, json.loads(Path(entrada).read_text(encoding="utf-8"))))
    print(saida, Path(saida).stat().st_size, "bytes")
