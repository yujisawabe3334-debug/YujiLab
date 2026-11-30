#!/usr/bin/env python3
"""
教材（問題のJSON）をパスワードで暗号化して site/data/study/ に置くスクリプト。
暗号化前のファイルは private/ に置き、Git には入れない（.gitignore 済み）。

使い方:
  python scripts/encrypt_deck.py private/5a.json site/data/study/5a.enc.json
  （パスワードは環境変数 DECK_PASSWORD か、実行時の入力で渡す）

方式: PBKDF2-SHA256（60万回）で鍵を作り、AES-256-GCM で暗号化。
ブラウザの Web Crypto でそのまま復号できる形式。
"""
import base64
import getpass
import json
import os
import sys

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

ITER = 600_000


def encrypt(plain: bytes, password: str) -> dict:
    salt = os.urandom(16)
    iv = os.urandom(12)
    key = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=ITER).derive(password.encode())
    ct = AESGCM(key).encrypt(iv, plain, None)
    b64 = lambda b: base64.b64encode(b).decode()
    return {"enc": "aes-256-gcm/pbkdf2-sha256", "iter": ITER, "salt": b64(salt), "iv": b64(iv), "data": b64(ct)}


def main():
    src, dst = sys.argv[1], sys.argv[2]
    password = os.environ.get("DECK_PASSWORD") or getpass.getpass("パスワード: ")
    with open(src, "rb") as f:
        plain = f.read()
    json.loads(plain)  # 形式チェック
    with open(dst, "w") as f:
        json.dump(encrypt(plain, password), f)
    print(f"暗号化しました: {dst}")


if __name__ == "__main__":
    main()
