import json, re, glob, time, concurrent.futures as cf, urllib.request, urllib.parse
B = "https://www.rmtcgoiania.com.br/"
H = {"User-Agent": "Mozilla/5.0 (Bussola A.M.C. Jardim America)"}
linhas = set()
for f in glob.glob('/home/claude/repo/scripts/dados/rmtc/pontos_*.jsonl'):
    for l in open(f, encoding='utf-8'):
        linhas.update(json.loads(l).get('linhas') or [])
linhas = sorted(linhas)
def pega(url, data=None):
    for t in range(3):
        try: return urllib.request.urlopen(urllib.request.Request(url, data=data, headers=H), timeout=25).read()
        except Exception as e:
            if getattr(e, 'code', 0) == 404: return None
            time.sleep(1.5 * (t + 1))
    return None
def uma(n):
    out = {"n": n}
    for s in ("ida", "volta"):
        b = pega(f"{B}components/com_rmtclinhas/satelite/{n}{s}.kml")
        if b: open(f"/home/claude/rmtc/kml/{n}{s}.kml", "wb").write(b)
        out[s] = bool(b)
    h = pega(B + "index.php", urllib.parse.urlencode({"option": "com_rmtclinhas", "view": "linha", "linha": n, "format": "raw"}).encode())
    if h:
        t = h.decode("utf-8", "ignore"); m = re.search(r"<h2[^>]*><span>[^<]*</span>\s*([^<]+)</h2>", t)
        out["nome"] = m.group(1).strip() if m else ""
    j = pega(B + "index.php", urllib.parse.urlencode({"option": "com_rmtclinhas", "view": "buscaarealinha", "linha": n, "format": "raw"}).encode())
    if j:
        try: out["info"] = json.loads(j.decode("utf-8", "ignore"))
        except Exception: pass
    return out
with cf.ThreadPoolExecutor(6) as ex, open("/home/claude/rmtc/linhas.jsonl", "w") as f:
    for r in ex.map(uma, linhas): f.write(json.dumps(r, ensure_ascii=False) + "\n"); f.flush()
print("FIM", len(linhas))
