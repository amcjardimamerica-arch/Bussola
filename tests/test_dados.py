"""Confere os arquivos de docs/data (sem rede): é o contrato entre o extrator e o mapa."""
from __future__ import annotations

import gzip
import json
import math
import re
import shutil
import subprocess
from pathlib import Path

import pytest
from shapely.geometry import Point, Polygon, shape

from conftest import DADOS, DOCS, ler

KM2_POR_GRAU2 = (111.32 ** 2) * math.cos(math.radians(16.69))
VIZINHOS_COM_DIVISA = {"Abadia de Goiás", "Aparecida de Goiânia", "Goianira", "Goianápolis", "Nerópolis",
                       "Santo Antônio de Goiás", "Senador Canedo", "Trindade"}


def test_arquivos_existem():
    for nome in ("territorio.geojson", "bairros.json", "edificios.json", "lugares.json",
                 "logradouros.json", "camadas.json", "manifest.json"):
        assert (DADOS / nome).stat().st_size > 500, nome


def test_goiania(territorio, goiania):
    assert goiania.is_valid and goiania.geom_type == "Polygon"
    area = goiania.area * KM2_POR_GRAU2
    assert 700 < area < 780, f"área de Goiânia fora do esperado: {area:.1f} km²"
    props = territorio["features"][0]["properties"]
    assert abs(props["area_km2"] - area) / area < 0.01
    o, s, l, n = territorio["bbox"]
    assert goiania.bounds == (o, s, l, n) or all(
        abs(a - b) < 1e-4 for a, b in zip(goiania.bounds, (o, s, l, n)))
    assert goiania.contains(Point(-49.2556, -16.6816)), "Praça Cívica deve estar em Goiânia"


def test_limitrofes(territorio, goiania):
    vizinhos = [f for f in territorio["features"] if f["properties"]["tipo"] == "vizinho"]
    nomes = {f["properties"]["nome"] for f in vizinhos}
    assert VIZINHOS_COM_DIVISA <= nomes, f"faltam limítrofes: {VIZINHOS_COM_DIVISA - nomes}"
    assert "Goiânia" not in nomes and len(nomes) == len(vizinhos)
    for f in vizinhos:
        p, g = f["properties"], shape(f["geometry"])
        assert g.is_valid, p["nome"]
        # a máscara não pode invadir Goiânia nem deixar fresta visível na divisa
        assert g.intersection(goiania).area * KM2_POR_GRAU2 < 0.02, f"{p['nome']} sobrepõe Goiânia"
        assert g.distance(goiania) * 111_320 < 50, f"{p['nome']} não encosta em Goiânia"
        assert g.contains(Point(p["rotulo"])), f"rótulo de {p['nome']} fora do território"
        assert p["contato"] in ("divisa", "vertice")
        assert (p["divisa_km"] > 0.1) == (p["contato"] == "divisa")
        if p["nome"] in VIZINHOS_COM_DIVISA:
            assert p["contato"] == "divisa" and p["divisa_km"] > 5


def test_bairros(territorio):
    bairros = ler("bairros.json")["bairros"]
    assert len(bairros) > 1000
    o, s, l, n = territorio["bbox"]
    for b in bairros:
        assert b["n"] and b["k"] and b["id"]
        assert o - 0.02 <= b["c"][0] <= l + 0.02 and s - 0.02 <= b["c"][1] <= n + 0.02, b["n"]
        assert b["e"][0] <= b["c"][0] <= b["e"][2] and b["e"][1] <= b["c"][1] <= b["e"][3], b["n"]
    assert [b["pop"] for b in bairros[:50]] == sorted((b["pop"] for b in bairros[:50]), reverse=True)
    assert any(b["k"].endswith("jardim america") for b in bairros)
    assert 1_000_000 < sum(b["pop"] for b in bairros) < 2_000_000


def test_edificios(territorio, goiania):
    d = ler("edificios.json")
    eds = d["edificios"]
    assert len(eds) > 3000 and d["metros_por_pavimento"] > 0
    assert [e["p"] for e in eds] == sorted((e["p"] for e in eds), reverse=True)
    assert len({e["id"] for e in eds}) == len(eds), "edifício repetido"
    fora = 0
    for e in eds:
        assert isinstance(e["p"], int) and 0 <= e["p"] <= 80, e["n"]
        base = Polygon(e["f"])
        assert base.is_valid and len(e["f"]) >= 3, e["n"]
        area_m2 = base.area * KM2_POR_GRAU2 * 1e6
        assert 30 < area_m2 < 6000, f"{e['n']}: base de {area_m2:.0f} m²"
        fora += not goiania.buffer(0.001).contains(Point(e["c"]))
    assert fora == 0, f"{fora} edifícios fora de Goiânia"


def test_logradouros():
    d = ler("logradouros.json")
    assert len(d["ruas"]) > 10_000 and len(d["bairros"]) > 50
    for ident, nome, idx in d["ruas"]:
        assert ident and nome and 0 <= idx < len(d["bairros"])
    assert any("Anhangüera" in r[1] for r in d["ruas"])


def test_lugares(goiania):
    lugares = ler("lugares.json")["lugares"]
    tipos = {x["tipo"] for x in lugares}
    assert {"parque", "educacao", "saude"} <= tipos and len(lugares) > 300
    perto = goiania.buffer(0.01)
    for x in lugares:
        assert x["n"] and perto.contains(Point(x["c"])), x["n"]


def test_lugares_complemento(goiania):
    """1.29.0: Lago das Rosas, shoppings, terminais e grandes equipamentos (Rodoviária, Centro de Convenções) na busca."""
    lugares = ler("lugares_complemento.json")["lugares"]
    nomes = {x["n"] for x in lugares}
    assert "Lago das Rosas" in nomes and "Rodoviária de Goiânia" in nomes and "Centro de Convenções" in nomes, sorted(nomes)[:30]
    assert any(n.startswith("Terminal ") for n in nomes) and any(x["r"] == "Shopping" for x in lugares)
    # só nomes próprios dos grandes equipamentos: as partes ("Gramado", "Guarita"…) ficam de fora
    assert not {"Gramado", "Guarita", "Galpão", "Arquibancada"} & nomes
    perto = goiania.buffer(0.15)  # terminais do Eixo Anhanguera também em Aparecida, Senador Canedo e Trindade
    for x in lugares:
        assert x["n"] and perto.contains(Point(x["c"])), x["n"]


def test_camadas():
    c = ler("camadas.json")
    temas = c["temas"]
    oficiais = [t for t in temas if t["oficial"]]
    assert len(oficiais) >= 12, "o portal tinha 15 temas na extração de referência"
    assert len({t["chave"] for t in temas}) == len(temas)
    consulta = [t for t in temas if t["somente_consulta"]]
    assert len(consulta) == 1 and consulta[0]["chave"] == "Feature_Base"
    assert {0, 1, 2} <= {x["id"] for x in consulta[0]["camadas"]}
    for t in temas:
        assert t["url"].startswith("https://") and t["url"].endswith("/MapServer"), t["chave"]
        ids = [x["id"] for x in t["camadas"]]
        assert ids and len(set(ids)) == len(ids), t["chave"]
        for x in t["camadas"]:
            assert x["pai"] == -1 or x["pai"] in ids, f"{t['chave']}: pai inexistente"
    chaves = {b["chave"] for b in c["bases"]}
    assert {"orto2006", "orto2011", "orto2016", "basico"} <= chaves
    assert all(9 <= b["nivel_minimo"] <= 13 for b in c["bases"])
    assert c["hibrido"]["url"].endswith("Mapa_Basico3/MapServer")
    assert len(c["catalogo_servidor"]) >= 40


def test_sistema_autossuficiente():
    """Tudo do próprio site (CesiumJS, fontes, relevo e banco), com UMA exceção decidida pelo titular (1.25): as
    imagens de satélite da Esri (atual e Wayback). Nada de CDN, Google, Prefeitura ou relevo externo."""
    import re
    import gzip as gz
    raiz = DADOS.parent
    assert (raiz / "vendor/cesium/Cesium.js").stat().st_size > 3_000_000
    assert (raiz / "vendor/cesium/Workers").is_dir() and (raiz / "vendor/cesium/Assets/approximateTerrainHeights.json").is_file()
    assert json.loads((raiz / "vendor/cesium/versao.json").read_text())["versao"] == "1.132.0"
    meta = json.loads((raiz / "relevo/goiania.json").read_text(encoding="utf-8"))
    bruto = gz.decompress((raiz / "relevo/goiania.bin.gz").read_bytes())
    assert len(bruto) == meta["largura"] * meta["altura"] * 2 and 600 < meta["minimo"] < meta["maximo"] < 1100
    assert len(list((raiz / "relevo/sombra").rglob("*.png"))) > 100
    esri = {"services.arcgisonline.com", "server.arcgisonline.com", "wayback.maptiles.arcgis.com"}
    for pagina in ("index.html", "sistema.html", "validacao.html"):
        html = (raiz / pagina).read_text(encoding="utf-8")
        externos = set(re.findall(r"https://([a-z0-9.*-]+)", html)) - {"www.w3.org"}
        # api.github.com: banco de dados gravável (repositório privado Bussola-dados), só com a senha de gravação
        assert externos <= {"ipwho.is", "script.google.com", "script.googleusercontent.com", "api.github.com"} | esri, (pagina, externos)
    proibidos = re.compile(r"jsdelivr|googleapis|gstatic|elevation3d")  # a Prefeitura só como nome das consultas (a CSP bloqueia)
    for js in (raiz / "js").glob("*.js"):
        texto = js.read_text(encoding="utf-8")
        if js.name == "config.js":
            texto = re.sub(r"const REST = '[^']*';", "", texto)  # nome das consultas que o banco local responde
        assert not proibidos.search(texto), js.name
    externos_js = set(re.findall(r"https://([a-z0-9.-]+)", (raiz / "js/config.js").read_text(encoding="utf-8")))
    assert externos_js <= esri | {"portalmapa.goiania.go.gov.br", "ipwho.is", "script.google.com"}, externos_js


def test_manifesto():
    m = ler("manifest.json")
    assert m["atualizado_em"].endswith("Z") and m["versao_extrator"]
    assert set(m["etapas"]) >= {"territorio", "bairros", "edificios", "lugares", "logradouros", "camadas"} and "satelite" not in m["etapas"]
    assert len(m["etapas"]["territorio"]["vizinhos"]) >= 8


def test_usuarios_sem_senha_em_texto():
    """O arquivo de acesso guarda só resumos PBKDF2; nunca a senha."""
    import json
    from conftest import DOCS
    dados = json.loads((DOCS / "acesso" / "usuarios.json").read_text(encoding="utf-8"))
    assert dados["usuarios"], "precisa haver ao menos um usuário"
    for u in dados["usuarios"]:
        assert set(u) <= {"login", "nome", "perfil", "ativo", "sal", "iteracoes", "resumo"}, u.keys()
        assert u["login"] == u["login"].strip().lower()
        assert len(u["sal"]) == 32 and len(u["resumo"]) == 64 and u["iteracoes"] >= 310_000
    assert any(u.get("perfil") == "admin" for u in dados["usuarios"])


def test_script_de_usuarios(tmp_path, monkeypatch):
    import usuarios
    monkeypatch.setattr(usuarios, "ARQUIVO", tmp_path / "u.json")
    usuarios.main(["adicionar", "Maria.S", "Maria Souza", "--senha", "uma-senha-boa"])
    import json
    u = json.loads((tmp_path / "u.json").read_text())["usuarios"][0]
    assert u["login"] == "maria.s" and u["resumo"] == usuarios.resumo("uma-senha-boa", u["sal"])
    usuarios.main(["desativar", "maria.s"])
    assert json.loads((tmp_path / "u.json").read_text())["usuarios"][0]["ativo"] is False
    assert "-" in usuarios.gerar_senha() and len(usuarios.gerar_senha()) == 14


def test_levantamento_da_associacao():
    """Levantamento do Jardim América e do Nova Suíça: todas as abas e camadas do KML."""
    d = ler("levantamento.json")
    assert d["bairros"] == ["Jardim América", "Nova Suíça"]
    assert len(d["limites"]) == 2 and all(lim["aneis"] and len(lim["aneis"][0]) > 50 for lim in d["limites"])
    assert len(d["lotes"]) > 8000 and all(l["g"] and len(l["g"][0]) >= 6 for l in d["lotes"])
    assert all(len(l["v"]) == len(d["colunas_lote"]) for l in d["lotes"])
    assert {"Contatos do levantamento", "Telefones do levantamento", "ID do lote (Mapa Fácil)"} <= set(d["colunas_lote"])
    assert sum(f["n"] for f in d["finalidades"]) == len(d["lotes"])
    assert len(d["empresas"]["linhas"]) > 13000 and {"Telefone", "E-mail", "CNPJ"} <= set(d["empresas"]["colunas"])
    assert sum(1 for e in d["empresas"]["linhas"] if e["lote"] is not None) > 13000
    assert len(d["empresas_sem_lote"]["linhas"]) > 3000 and len(d["google"]["linhas"]) > 200
    assert len(d["condominios"]["linhas"]) > 500 and len(d["areas"]) > 100
    e = d["eleitoral"]
    tipos = {p["tipo"] for p in e["pontos"]}
    assert tipos == {"geral", "ct", "transferido", "sem"} and len(e["setas"]) > 150
    assert len({p["grupo"] for p in e["pontos"] if p["tipo"] == "geral"}) >= 9
    assert len(e["locais"]["linhas"]) > 300 and len(e["conselho"]["linhas"]) > 100


def test_canteiros_centrais_e_nomes_completos():
    """Canteiros centrais estimados só no Jardim América e na Nova Suíça, no formato das áreas do levantamento."""
    d = ler("areas_complemento.json")
    lev = ler("levantamento.json")
    assert d["nomes"]["Praça C232"] == "Praça C232 - Praça do Imigrante Italiano"
    assert d["nomes"]["Praça C246"] == "Praça C246 - Praça José Rodrigues Naves Júnior"
    nomes_lev = {a["nome"] for a in lev["areas"]}
    assert set(d["nomes"]) <= nomes_lev
    assert len(d["areas"]) >= 10
    for a in d["areas"]:
        assert a["cat"] == "Canteiros Centrais e Áreas Remanescentes" and a["nome"].startswith("Canteiro Central - Av. ")
        assert a["bai"] in lev["bairros"] and a["nome"].endswith(a["bai"]) and a["estimado"] is True
        assert len(a["v"]) == len(lev["colunas_area"]) and a["v"][-1].startswith(("AP-JA-CC", "AP-NS-CC"))
        assert a["g"] and all(len(anel) >= 6 for anel in a["g"])
        x = y = 0
        for i in range(0, len(a["g"][0]), 2):
            x += a["g"][0][i]
            y += a["g"][0][i + 1]
            assert -49.31 < x / 1e6 < -49.25 and -16.73 < y / 1e6 < -16.68
    assert any("T63" in a["nome"] for a in d["areas"]) and any("T9 " in a["nome"] for a in d["areas"])
    assert len({a["v"][-1] for a in d["areas"]}) == len(d["areas"])


def test_conselho_tutelar_regioes_oficiais():
    """6 Conselhos Tutelares = 2 Regiões da SEPLAM cada (Resolução CMDCA 85/2023), com bairros e locais do edital de 2023."""
    d = ler("conselho_regioes.geojson")
    ct = {f["properties"]["regiao"]: f for f in d["features"] if f["properties"]["tipo"] == "conselho"}
    sub = {f["properties"]["regiao"]: f["properties"]["conselho"] for f in d["features"] if f["properties"]["tipo"] == "regiao_administrativa"}
    assert set(ct) == {"Centro-Sul", "Oeste", "Noroeste", "Norte", "Leste", "Campinas"} and len(sub) == 12
    assert sub["Central"] == sub["Sul"] == "Centro-Sul" and sub["Oeste"] == "Campinas" and sub["Sudoeste"] == "Oeste"
    assert "Resolução CMDCA" in d["nota"]
    lev = ler("levantamento.json")
    k = lev["eleitoral"]["conselho"]
    assert sum(f["properties"]["locais"] for f in ct.values()) == len(k["linhas"])
    ja = Point(-49.2857, -16.7077)
    assert shape(ct["Centro-Sul"]["geometry"]).contains(ja)
    assert any("Jardim Am" in b for b in ct["Centro-Sul"]["properties"]["bairros"])
    for p in (f["properties"] for f in ct.values()):
        assert p["bairros_n"] > 40 and p["populacao"] > 100000 and 40 < p["area_km2"] < 260 and p["sede"]
    # os 6 Conselhos cobrem o município inteiro, até o limite (áreas sem bairro incluídas)
    ter = ler("territorio.geojson")
    limite = shape(next(f for f in ter["features"] if f["properties"].get("tipo") == "goiania")["geometry"]).buffer(0)
    from shapely.ops import unary_union
    juntos = unary_union([shape(f["geometry"]).buffer(0) for f in ct.values()])
    assert limite.difference(juntos).area * 11800 < 0.5      # menos de 0,5 km² de fresta (simplificação)
    assert juntos.difference(limite).area * 11800 < 0.5      # nada fora do município
    # as regiões não se sobrepõem
    gs = [shape(f["geometry"]) for f in ct.values()]
    for i in range(len(gs)):
        for j in range(i + 1, len(gs)):
            assert gs[i].intersection(gs[j]).area < 1e-6


def test_condominios_e_unidades():
    """Condomínio = mais de 5 inscrições de IPTU (ou outro indício); cada unidade tem a sua base e " -- " é a geral."""
    d = ler("levantamento.json")
    tipos = {"Condomínio horizontal (casas)", "Condomínio residencial", "Condomínio comercial", "Condomínio misto"}
    cores = {f["nome"]: f["cor"] for f in d["finalidades"]}
    assert tipos <= set(cores) and len({cores[t] for t in tipos}) == 4, "cada tipo de condomínio tem a sua cor"
    assert "Condominial" not in cores
    u = d["unidades"]
    assert u["colunas"][:3] == ["Unidade", "Tipo da unidade", "Inscrição de IPTU da unidade"]
    condominios = [i for i, l in enumerate(d["lotes"]) if l["f"] in tipos]
    assert len(condominios) > 500 and set(u["por_lote"]) == {str(i) for i in condominios}
    for i in condominios:
        linhas = u["por_lote"][str(i)]
        assert linhas[0][0] == " -- " and linhas[0][1] == "Condomínio (geral)", d["lotes"][i]["v"][:4]
        assert all(str(x[-1]).startswith("UN-") for x in linhas[1:]) and str(linhas[0][-1]).startswith("LT-")
        assert d["lotes"][i]["g"], "todo condomínio tem polígono"
    horizontais = [i for i in condominios if d["lotes"][i]["f"] == "Condomínio horizontal (casas)"]
    casas = sum(1 for i in horizontais for x in u["por_lote"][str(i)][1:] if x[1] == "Casa")
    assert casas > 300
    k = d["colunas_lote"].index("Unidades no cadastro")
    assert all(l["f"] in tipos for l in d["lotes"] if (l["v"][k] or 0) > 5), "mais de 5 inscrições é sempre condomínio"


def test_predios_conferidos_pelo_iptu():
    """Todo lote com mais de 5 inscrições de IPTU vira prédio na camada Edifícios 3D, com polígono e andares."""
    d, lv = ler("predios.json"), ler("levantamento.json")
    predios = {p["ci"]: p for p in d["predios"]}
    assert len(d["predios"]) > 600 and all(len(p["f"]) >= 3 and p["p"] >= 1 and p["lv"] == 1 for p in d["predios"])
    kci, kun = lv["colunas_lote"].index("Inscrição do lote (CI)"), lv["colunas_lote"].index("Unidades no cadastro")
    faltam = [l["v"][kci] for l in lv["lotes"] if (l["v"][kun] or 0) > 5 and str(l["v"][kci]) not in predios]
    assert not faltam, f"lotes com mais de 5 IPTU sem prédio: {faltam[:5]}"
    assert all(p["p"] == 1 for p in d["predios"] if p["uso"] == "horizontal"), "condomínio horizontal tem 1 andar de altura"
    assert {p["uso"] for p in d["predios"]} <= {"horizontal", "residencial", "comercial", "misto", "indefinido"}
    nomes = {p["n"]: p["p"] for p in d["predios"]}
    assert nomes["RES KINGDOM PARK"] >= 50 and nomes["JARDA BY PALME"] >= 23
    assert nomes["RES AMERICAN GARDEN"] >= 12, "andares pela numeração das unidades (AP 1202), não o 2 do cadastro"


def test_predios_com_base_da_torre_e_nao_do_lote():
    """A torre não ocupa o terreno inteiro: prédios do Mapa Fácil mantêm o desenho anterior e os novos têm base estimada."""
    d, ed = ler("predios.json"), {e["id"]: e for e in ler("edificios.json")["edificios"]}
    P = d["predios"]
    assert all(p.get("lote") and p.get("base_3d") for p in P)
    mf = [p for p in P if p.get("mf") is not None]
    assert len(mf) > 250 and all(p["f"] == ed[p["mf"]]["f"] for p in mf), "mesmo desenho do Mapa Fácil de antes"
    assert set(d["substitui"]) == {p["mf"] for p in mf}
    altos = [p for p in P if p["p"] > 3]
    assert not [p["n"] for p in altos if p["f"] == p["lote"]], "torre não pode ser o lote inteiro"
    assert any(p["base_3d"].startswith("Estimada pela imagem") for p in altos)
    assert any(p.get("fx") for p in P if p["uso"] == "horizontal"), "casas de condomínio horizontal, cada uma com sua forma"


def test_nomes_de_bairro_sem_tipo():
    b = {x["id"]: x for x in ler("bairros.json")["bairros"]}
    assert b["000400000015"]["n"] == "Jardim América" and b["000400000017"]["n"].startswith("Nova Sui")
    nomes = [x["n"] for x in b.values()]
    assert not any(n.split()[0] in ("Bro", "S", "Cj", "Cjr", "Jd", "Vl", "Res", "Prq") for n in nomes if n)
    import extrair_dados as ex
    assert ex.nome_bairro("S", "Bueno", "S Bueno") == "Bueno" and ex.nome_bairro("Jd", "Goiás", "Jd Goiás") == "Jardim Goiás"
    assert ex.nome_bairro("Bro", "da Vitória", "Bro da Vitória") == "Bairro da Vitória"


def test_infraestrutura_e_manutencao():
    d = ler("levantamento.json")
    assert d["manutencao"].startswith("https://claude.ai/artifact/")
    assert [l["lotes"] for l in d["limites"]] == [8029, 984] and len(d["limites_oficiais"]) == 2
    bl, ip = d["bocas"], d["iluminacao"]
    kb = bl["colunas"].index("Unidades em sequência")
    assert len(bl["linhas"]) == 830 and sum(b["v"][kb] for b in bl["linhas"]) == 1580
    assert all((DADOS.parent / "img" / "icones" / b["icone"]).exists() for b in bl["linhas"])
    assert len(ip["linhas"]) == 4147 and (DADOS.parent / "img" / "icones" / "lampada.png").exists()
    k = d["colunas_lote"].index("Código para manutenção")
    assert all(str(l["v"][k]).startswith("LT-") for l in d["lotes"])


def test_lotes_dos_locais_de_votacao():
    """Cada local de votação tem o lote do colégio (polígono) para o destaque no mapa."""
    d = ler("eleitoral_lotes.json")["lotes"]
    pontos = {f'{p["lon"]},{p["lat"]}' for p in ler("levantamento.json")["eleitoral"]["pontos"]}
    assert len(set(d) & pontos) >= 0.9 * len(pontos), (len(d), len(pontos))
    for k, l in d.items():
        assert l["aneis"] and len(l["aneis"][0]) >= 4, k
        lon, lat = map(float, k.split(","))
        assert -49.6 < lon < -48.9 and -17.0 < lat < -16.3


def test_postes_dos_bairros():
    d = ler("postes.json")
    p = d["postes"]
    assert d["resumo"]["kml"] == 4489 and len(p) >= 4489
    assert len({x["codigo"] for x in p}) == len(p)
    assert sum(x["transformador"] for x in p) > 400 and {x["material"] for x in p} >= {"R", "Q", "M"}
    assert all(-49.4 < x["lon"] < -49.2 and -16.8 < x["lat"] < -16.6 for x in p)
    assert any(x["datas"] for x in p)


def test_nenhum_fluxo_automatico_consulta_o_mapa_facil():
    """Nada roda sozinho para consultar o Mapa Fácil. Além dos testes, só a rotina pedida pelo titular (1.102), que leva ao banco os cadastros das contas."""
    pasta = Path(__file__).resolve().parent.parent / ".github" / "workflows"
    fluxos = sorted(p.name for p in pasta.glob("*.y*ml"))
    assert fluxos == ["bussola-cadastros.yml", "bussola-testes.yml"], fluxos
    testes, cadastros = ((pasta / n).read_text(encoding="utf-8") for n in ("bussola-testes.yml", "bussola-cadastros.yml"))
    assert "schedule" not in testes and "cron" not in testes
    assert all(t not in testes + cadastros for t in ("portalmapa", "extrair_dados", "extrair_mapafacil"))
    assert [l.strip() for l in cadastros.splitlines() if "git add" in l] == ["git add docs/data/bairros/cadastros"]


def test_banco_gravavel_chave_cifrada_e_nenhum_segredo_no_site():
    """A chave de acesso do banco gravável só existe cifrada (acesso/gravacao.json); nenhum arquivo do site ou do
    repositório traz chave do GitHub em claro, nem a senha de gravação."""
    import re
    from pathlib import Path
    raiz = Path(__file__).resolve().parent.parent
    g = json.loads((raiz / "docs/acesso/gravacao.json").read_text(encoding="utf-8"))
    assert g["repo_dados"].endswith("/Bussola-dados") and g["iteracoes"] >= 600000
    assert all(len(g[k]) > 10 for k in ("sal", "iv", "cifra")) and "token" not in g
    segredo = re.compile(r"github_pat_[A-Za-z0-9_]{20,}|ghp_[A-Za-z0-9]{30,}")
    for pasta in ("docs/js", "docs/acesso", "docs/data", "scripts", "tests", ".github"):
        for arq in (raiz / pasta).rglob("*"):
            if arq.is_file() and arq.suffix in (".js", ".json", ".py", ".yml", ".html", ".md", ".geojson") and arq.stat().st_size < 3_000_000:
                assert not segredo.search(arq.read_text(encoding="utf-8", errors="ignore")), arq
    js = (raiz / "docs/js/gravacao.js").read_text(encoding="utf-8")
    assert "AES-GCM" in js and "PBKDF2" in js and "localStorage.setItem(chaveLocal()" in js


def test_banco_leve_igual_ao_completo():
    """1.96.0: os arquivos leves (só para desenhar) têm os mesmos blocos, registros, geometrias e valores dos completos."""
    BANCO = DOCS / "banco"
    camadas = [(s, i, c) for s, v in json.loads((BANCO / "manifesto.json").read_text(encoding="utf-8"))["servicos"].items() for i, c in v["camadas"].items() if c.get("leve") is not None]
    assert len(camadas) >= 15
    for s, i, c in camadas:
        partes = [str(c["z"]), *([f"v{c['zv']}"] if c.get("zv") is not None else [])] if c.get("z") is not None else ["."]
        for parte in partes:
            nomes = [{a.name for a in (BANCO / raiz / s / i / parte).glob("*.json.gz")} for raiz in ("dados", "leve")]
            assert nomes[0] == nomes[1], (s, i, parte, "rodar scripts/banco_leve.py")
    if not shutil.which("node"):
        pytest.skip("sem node para comparar o conteúdo")
    r = subprocess.run(["node", str(Path(__file__).with_name("equivalencia_leve.mjs")), str(DOCS)], capture_output=True, text=True, timeout=300)
    assert r.returncode == 0, r.stderr[-800:]
    d = json.loads(r.stdout)
    assert d["comparadas"] > 100000 and not d["erros"], d["erros"][:5]


def test_segmentos_da_associacao_em_dia():
    """segmentos.json é gerado do levantamento: rode scripts/segmentos_associacao.py quando os dados mudarem."""
    import segmentos_associacao
    salvo = ler("associacao/segmentos.json")
    assert json.loads(json.dumps(segmentos_associacao.gerar())) == salvo
    assert len(salvo["segmentos"]) == 25 and salvo["comerciais"] == 18 and len(salvo["lotes"]) > 4000


def test_script_do_drive_so_apaga_o_que_ja_esta_no_site():
    if not shutil.which("node"): pytest.skip("sem Node")
    r = subprocess.run(["node", str(Path(__file__).parent / "cadastro_associacao_gs.mjs")], capture_output=True, text=True)
    assert r.returncode == 0 and "ok" in r.stdout, r.stderr[-1500:]


def test_cadastros_recebidos_entram_no_banco(tmp_path):
    """Só contas ativas e registros cifrados; em cada lote vale o mais recente, e a chave do cofre da conta não muda."""
    import receber_cadastros as rc
    em = lambda n: f"2027-01-01T10:00:0{n}.000Z"
    conta = lambda lotes, k="k" * 100: {"chave_cofre": k, "lotes": lotes}
    fila = {"ana": conta({"X|1|1": {"em": em(2), "c": "a" * 30}, "X|1|2": {"em": em(1), "c": "nome aberto"}, "ruim": {"em": em(1), "c": "a" * 30}}), "../fora": conta({"X|1|1": {"em": em(1), "c": "a" * 30}}), "saiu": conta({"X|1|1": {"em": em(1), "c": "a" * 30}})}
    assert rc.receber(fila, tmp_path, {"ana", "../fora"}) == 1
    assert sorted(p.name for p in tmp_path.iterdir()) == ["ana.json", "indice.json"]
    assert rc.receber({"ana": conta({"X|1|1": {"em": em(1), "c": "v" * 30}})}, tmp_path, {"ana"}) == 0
    assert rc.receber({"ana": conta({"X|1|1": {"em": em(3), "c": "n" * 30}}, "z" * 100)}, tmp_path, {"ana"}) == 1
    assert rc.receber({"ana": conta({"X|1|1": {"em": em(3), "c": "m" * 30}})}, tmp_path, {"ana"}) == 1  # o mesmo, cifrado de novo
    d = json.loads((tmp_path / "ana.json").read_text(encoding="utf-8"))
    assert d["lotes"] == {"X|1|1": {"em": em(3), "c": "m" * 30}} and d["chave_cofre"] == "k" * 100
    sem = {"rui": {"chave_cofre": "", "lotes": {"X|1|1": {"em": em(1), "c": "a" * 30}}}}
    assert rc.receber(sem, tmp_path, {"rui"}) == 1 and rc.receber({"rui": conta({})}, tmp_path, {"rui"}) == 1 and rc.receber({"rui": conta({})}, tmp_path, {"rui"}) == 0  # a chave chega depois
    assert json.loads((tmp_path / "indice.json").read_text(encoding="utf-8")) == {"contas": ["ana", "rui"]}
    assert rc.endereco().endswith("/exec")


def test_banco_dos_bairros():
    """Banco dos dois bairros (scripts/banco_bairros.py): colunas novas, situação de cada lote e desenho sem repetição."""
    d = ler("levantamento.json")
    c = {n: i for i, n in enumerate(d["colunas_lote"])}
    assert len(c) == len(d["colunas_lote"]) and {"Situação cadastral", "Ocupação provável", "Foto aérea"} <= set(c)
    assert all(len(l["v"]) == len(c) for l in d["lotes"])
    sem = [l for l in d["lotes"] if l["v"][c["Situação cadastral"]] == "Sem cadastro"]
    assert sem and {l["f"] for l in sem} == {"Abandonado", "Não identificado"}
    assert all(l["v"][c["Foto aérea"]] for l in sem)
    assert all(l["f"] == l["v"][c["Finalidade"]] for l in d["lotes"])
    desenhos = [json.dumps(l["g"]) for l in d["lotes"]]
    assert len(set(desenhos)) == len(desenhos)


def test_um_registro_por_lote():
    """Cada lote tem nome e identificador só dele, desenho sem invadir o vizinho, e cada empresa e inscrição fica num lote só."""
    pytest.importorskip("shapely")
    import lote_unico
    d = ler("levantamento.json"); c = d["colunas_lote"]
    assert len({(l["b"], l["q"], l["l"]) for l in d["lotes"]}) == len(d["lotes"]) == len({l["v"][c.index("ID do lote (Mapa Fácil)")] for l in d["lotes"]})
    assert not lote_unico.sobreposicoes(d, 1.0)[0]
    e, s, u = d["empresas"], d["empresas_sem_lote"], d["unidades"]
    lote = {x["v"][e["colunas"].index("CNPJ")]: x["lote"] for x in e["linhas"]}
    assert len(lote) == len(e["linhas"]) and not set(lote) & {v[s["colunas"].index("CNPJ")] for v in s["linhas"]}
    vistas = set()
    for i, us in u["por_lote"].items():
        for x in us:
            insc = x[u["colunas"].index("Inscrição de IPTU da unidade")]
            assert not insc or insc not in vistas; vistas.add(insc)
            assert all(lote[z] == int(i) for z in (x[u["colunas"].index("CNPJs ativos")] or "").split("; ") if z)
    n = {}
    for x in e["linhas"]: n[x["lote"]] = n.get(x["lote"], 0) + 1
    assert all((l["v"][c.index("CNPJs ativos no lote")] or 0) == n.get(i, 0) for i, l in enumerate(d["lotes"]))
    assert lote_unico.quadra_e_lotes("QUADRA 31;LOTE 12;CASA 03") == ("31", ["12"])
    assert lote_unico.quadra_e_lotes("QD.14-A LT.05 SL.03") == ("14A", ["5"])
    assert lote_unico.quadra_e_lotes("QUADRA605 LOTE 01 E 02") == ("605", ["1", "2"])


def test_so_cnpj_ativo_nos_dois_bairros():
    """Todo CNPJ do Jardim América e do Nova Suíça foi conferido na Receita Federal; quem não está ativo saiu de todas as tabelas."""
    r = json.loads((DOCS.parent / "scripts/dados/bairros/cnpj_validacao.json").read_text(encoding="utf-8")); c = r["contagem"]
    assert r["conferidos"] == c["ativa"] + sum(c.get(x, 0) for x in ("baixada", "suspensa", "inapta", "nula", "sem registro na base"))
    d = json.loads((DOCS / "data/levantamento-detalhes.json").read_text(encoding="utf-8")); texto = json.dumps(d)
    n = len(d["empresas"]["linhas"]) + len(d["empresas_sem_lote"]["linhas"])
    assert r["excluidos"] and n == r["conferidos"] - len(r["excluidos"]) + r["incluidos"] and not [x for x in r["excluidos"] if x in texto]
    sai = {re.sub(r"\D", "", x) for x, s in r["excluidos"].items() if "desde" in s}
    assert not [e[1] for a in (DOCS / "data/empresas").glob("*.json.gz") for e in json.loads(gzip.decompress(a.read_bytes())) if e[1] in sai]


def test_bairro_escrito_como_a_receita_escreve():
    from validar_cnpj import bairro_de
    assert {bairro_de(x) for x in ("JD AMERICA", "JD. AMERICA", "J. AMERICA", "BRO JARDIM AMERICA", "JARDIM AMRICA")} == {"Jardim América"}
    assert bairro_de("SETOR NOVA SUICA") == "Nova Suíça" and not any(map(bairro_de, ("JD GOIAS", "JARDIM EUROPA", "SET BUENO", "")))


def test_contatos_das_empresas():
    """Telefone com o nono dígito, sem número inventado; local público só entra na empresa com nome, telefone ou endereço que provem."""
    from contatos_empresas import OUTROS, REDES, parecido, rua_de, rua_numero
    from validar_cnpj import fone
    assert [fone("62", "90000001"), fone("062", "2000002"), fone("62", "32000003"), fone("0000", "00000000"), fone("62", "99999999")] == ["(62) 990000001", "(62) 32000002", "(62) 32000003", None, None]
    assert [rua_de(x) for x in ("Rua C-209 Quadra 518, 7", "R. C-209 - Sl 2", "AVENIDA C 209, 10", "Av. T 15, número 3", "")] == ["C209", "C209", "C209", "T15", ""]
    assert rua_numero("Av. T-11, 451 - Sl 311") == rua_numero("AVENIDA T 11, 451") == ("T11", 451) and rua_numero("R. C-209, 95") == ("C209", 95) and rua_numero("Rua T") is None
    assert parecido("Gêssi Cortinas e Decorações", "GESSI CORTINAS") and not parecido("Salão de Beleza Ana", "SALAO DE BELEZA EDEN")
    d = json.loads((DOCS / "data/levantamento-detalhes.json").read_text(encoding="utf-8")); n = json.loads((DOCS / "data/levantamento-nucleo.json").read_text(encoding="utf-8"))
    for t, linha in ((d["empresas"], lambda e: e["v"]), (d["empresas_sem_lote"], lambda e: e)): # contato abre com a senha do cofre
        ks = [t["colunas"].index(x) for x in ("Telefone", "E-mail", REDES, "WhatsApp") if x in t["colunas"]]; assert not [1 for e in t["linhas"] for k in ks if linha(e)[k]]
    k = n["colunas_lote"].index(OUTROS); assert all(len(v) == len(n["colunas_lote"]) and not v[k] for v in d["lotes_v"])


def test_empresas_incluidas_e_link_do_whatsapp():
    """1.109: empresas novas da Receita com lote, área e início; sócios só no cofre; WhatsApp só de link publicado."""
    from contatos_empresas import do_link
    assert [do_link(x) for x in ("https://wa.me/5562990000001?text=oi", "https://api.whatsapp.com/send?phone=556290000001", "https://wa.me/message/ABC", "https://instagram.com/x")] == ["(62) 990000001", "(62) 990000001", None, None]
    d = json.loads((DOCS.parent / "scripts/dados/levantamento.json").read_text(encoding="utf-8")); t = d["empresas"]; k = {c: i for i, c in enumerate(t["colunas"])}
    assert "socios_novos" not in d and len({e["v"][k["CNPJ"]] for e in t["linhas"]}) == len(t["linhas"]) > 14000
    assert not any(e["v"][k["WhatsApp"]] or e["v"][k["Telefone"]] for e in t["linhas"])
    dez = [e for e in t["linhas"] if str(e["v"][k["Início da atividade"]]).endswith("/2026") and str(e["v"][k["Início da atividade"]])[3:5] in ("11", "12")]
    assert len(dez) > 100 and all(e["v"][k["Área do comércio"]] and e["v"][k["Descrição do CNAE"]] for e in dez)


def test_whatsapp_da_empresa_vai_para_o_cofre():
    """1.108: a coluna opcional WhatsApp sai do arquivo aberto junto com os telefones."""
    from banco_bairros import separar, SOCIOS
    from contatos_empresas import REDES
    col = ["CNPJ", "Razão social", "Nome fantasia", "Telefone", "WhatsApp", "E-mail", REDES, SOCIOS]
    linha = ["11.222.333/0001-44", "X LTDA", "LOJA X", "(62) 30000000", "(62) 990000000", None, None, None]
    d = {"gerado_em": "x", "colunas_lote": [], "lotes": [], "empresas": {"colunas": col, "linhas": [{"v": linha}]}, "empresas_sem_lote": {"colunas": col, "linhas": []}, "unidades": {"colunas": ["Empresas"], "por_lote": {}}}
    cofre = separar(d)["empresas"]["11.222.333/0001-44"]
    assert linha[3] is None and linha[4] is None and cofre["WhatsApp"] == "(62) 990000000"


def test_fantasia_igual_ao_nome_do_socio_vai_para_o_cofre():
    """1.110: a empresa com nome próprio cuja fantasia é o nome do sócio não o deixa no arquivo aberto."""
    from banco_bairros import separar, SOCIOS
    from contatos_empresas import REDES
    col = ["CNPJ", "Razão social", "Nome fantasia", "Telefone", "E-mail", REDES, SOCIOS]
    a = ["11.222.333/0001-44", "X LTDA", "Fulana  de Teste", None, None, None, "FULANA DE TESTE (Sócio-Administrador); BELTRANO DE TESTE (Sócio)"]
    b = ["11.222.333/0002-25", "Y LTDA", "LOJA DA FULANA", None, None, None, "FULANA DE TESTE (Sócio)"]
    d = {"gerado_em": "x", "colunas_lote": [], "lotes": [], "empresas": {"colunas": col, "linhas": [{"v": a}, {"v": b}]}, "empresas_sem_lote": {"colunas": col, "linhas": []}, "unidades": {"colunas": ["Empresas"], "por_lote": {}}}
    cofre = separar(d)["empresas"]
    assert a[2] is None and a[1] == "X LTDA" and cofre["11.222.333/0001-44"]["Nome fantasia"] == "Fulana  de Teste"
    assert b[2] == "LOJA DA FULANA"
