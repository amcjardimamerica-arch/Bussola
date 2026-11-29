import json, re, sys, time, concurrent.futures as cf, urllib.request, urllib.parse
URL = "https://www.rmtcgoiania.com.br/index.php"
def busca(n):
    dados = urllib.parse.urlencode({"option": "com_rmtclinhas", "view": "pedbusca", "query": str(n), "format": "raw"}).encode()
    for t in range(3):
        try:
            req = urllib.request.Request(URL, data=dados, headers={"User-Agent": "Mozilla/5.0 (Bussola A.M.C. Jardim America)"})
            r = json.loads(urllib.request.urlopen(req, timeout=20).read().decode("utf-8", "ignore"))
            out = []
            for p in r.get("pontos") or []:
                if str(p.get("id")) != str(n): continue
                linhas = [re.sub(r"<[^>]+>", "", l).strip() for l in p.get("linhas") or []]
                area = [re.search(r"area-(\w+)", l).group(1) if re.search(r"area-(\w+)", l) else "" for l in p.get("linhas") or []]
                out.append({"n": int(n), "lat": p.get("lat"), "lng": p.get("lng"), "end": p.get("endereco"), "linhas": linhas, "areas": area})
            return out
        except Exception as e:
            time.sleep(1.5 * (t + 1))
    return [{"n": int(n), "erro": True}]
ini, fim = int(sys.argv[1]), int(sys.argv[2])
with open(f"/home/claude/rmtc/pontos_{ini}_{fim}.jsonl", "a") as f, cf.ThreadPoolExecutor(8) as ex:
    for res in ex.map(busca, range(ini, fim)):
        for p in res: f.write(json.dumps(p, ensure_ascii=False) + "\n")
        f.flush()
print("FIM", ini, fim)
