"""Testes de ponta a ponta no navegador (precisam de rede e do Chromium do Playwright).

    pip install -r requirements-dev.txt && playwright install chromium
    pytest -m navegador
"""
from __future__ import annotations

import functools
import hashlib
import http.server
import json
import os
import threading
import time

import pytest

from conftest import DOCS

pytestmark = pytest.mark.navegador
playwright_api = pytest.importorskip("playwright.sync_api")

ARGS_GL = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
           "--ignore-gpu-blocklist", "--enable-webgl"]


@pytest.fixture(scope="module")
def servidor():
    manipulador = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(DOCS))
    manipulador.log_message = lambda *a, **k: None
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), manipulador)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()


@pytest.fixture(scope="module")
def navegador():
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    with playwright_api.sync_playwright() as pw:
        b = pw.chromium.launch(args=ARGS_GL, proxy={"server": proxy, "bypass": "127.0.0.1,localhost"} if proxy else None)
        yield b
        b.close()


# Usuário de teste: a lista real de usuários é trocada por esta em todas as páginas.
SENHA_TESTE = "senha-de-teste-123"
_SAL = "a1" * 16
USUARIOS_TESTE = {"usuarios": [{"login": "teste", "nome": "Pessoa de Teste", "perfil": "membro", "ativo": True,
                                "sal": _SAL, "iteracoes": 1000,
                                "resumo": hashlib.pbkdf2_hmac("sha256", SENHA_TESTE.encode(), bytes.fromhex(_SAL), 1000).hex()}]}
SESSAO_TESTE = {"login": "teste", "nome": "Pessoa de Teste", "perfil": "membro", "marca": USUARIOS_TESTE["usuarios"][0]["resumo"][:12],
                "inicio": 0, "expira": int((time.time() + 3600) * 1000), "lembrar": True}
GPS_JARDIM_AMERICA = {"latitude": -16.70766, "longitude": -49.28568}


def _contexto(navegador, logado=True, **extra):
    # bypass_csp: o Playwright avalia expressões com eval, que a política de segurança da página (CSP) bloqueia.
    ctx = navegador.new_context(viewport={"width": 1280, "height": 800}, bypass_csp=True, **extra)
    ctx.route("**/acesso/usuarios.json", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps(USUARIOS_TESTE)))
    ctx.route("https://script.google.com/**", lambda r: r.abort())  # os testes nunca escrevem na planilha da Associação
    # O acesso de teste pertence à associação do Jardim América (o arquivo real lista só os logins reais).
    ass = json.loads((DOCS / "data" / "associacoes.json").read_text(encoding="utf-8"))
    ass["associacoes"][0]["logins"] = ass["associacoes"][0]["logins"] + ["teste"]
    ctx.route("**/data/associacoes.json", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps(ass)))
    if logado:
        ctx.add_init_script(f"localStorage.setItem('bussola:sessao', JSON.stringify({json.dumps(SESSAO_TESTE)}))")
    # Ortofotos: o banco já tem as fotos aéreas reais (scripts/extrair_ortofotos.py). Só se faltarem (banco montado
    # sem elas) os testes simulam as épocas com os blocos do Mapa Básico, para cobrir o fundo "Foto aérea".
    man = json.loads((DOCS / "banco" / "manifesto.json").read_text(encoding="utf-8"))
    imagens = man.setdefault("imagens", {})
    if "Mapa_Ortofoto2016v2" not in imagens and "Mapa_Basico3" in imagens:
        for s in ("Mapa_Ortofoto2016v2", "Mapa_Ortofoto2011v2", "Mapa_Ortofoto2006v2"):
            imagens.setdefault(s, dict(imagens["Mapa_Basico3"]))
        ctx.route("**/banco/manifesto.json*", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps(man)))

        def bloco_basico(r):
            arq = DOCS / "banco" / "blocos" / "Mapa_Basico3" / "/".join(r.request.url.split("?")[0].split("/blocos/")[1].split("/")[1:])
            r.fulfill(path=str(arq)) if arq.is_file() else r.fulfill(status=404, body="")
        ctx.route("**/banco/blocos/Mapa_Ortofoto*/**", bloco_basico)
    return ctx


@pytest.fixture(scope="module")
def mapa(navegador, servidor):
    """Abre o mapa uma vez (sem relevo nem edifícios, para ser rápido em CPU), já logado e com GPS simulado."""
    ctx = _contexto(navegador, geolocation=GPS_JARDIM_AMERICA, permissions=["geolocation"])
    pagina = ctx.new_page()
    erros = []
    pagina.on("pageerror", lambda e: erros.append(str(e)))
    pagina.goto(f"{servidor}/sistema.html#ed=0&r=0")
    pagina.wait_for_function("window.bussola && (window.bussola.pronto || window.bussola.erros.length)", timeout=180_000)
    pagina.erros_de_pagina = erros
    yield pagina
    ctx.close()


def test_abre_sem_erros(mapa):
    estado = mapa.evaluate("({pronto: bussola.pronto, erros: bussola.erros})")
    assert estado["pronto"], estado
    assert estado["erros"] == [] and mapa.erros_de_pagina == []
    assert mapa.evaluate("bussola.globo.chaveBase") == "satelite"
    assert mapa.evaluate("bussola.territorio.vizinhos.length") >= 8


def test_mascara_mostra_so_goiania(mapa):
    """Dentro de Goiânia o bloco da máscara é transparente; fora, cinza opaco."""
    r = mapa.evaluate("""() => {
      const p = bussola.globo.camadaMascara.imageryProvider;
      const pixel = (lon, lat) => {
        const nivel = 14, xy = p.tilingScheme.positionToTileXY(Cesium.Cartographic.fromDegrees(lon, lat), nivel);
        const tela = p.desenhar(xy.x, xy.y, nivel);
        return Array.from(tela.getContext('2d').getImageData(128, 128, 1, 1).data);
      };
      const camadas = bussola.globo.viewer.imageryLayers;
      return { centro: pixel(-49.2648, -16.6869), aparecida: pixel(-49.2469, -16.8198), longe: pixel(-47.9, -15.8),
               topo: camadas.get(camadas.length - 1) === bussola.globo.camadaMascara };
    }""")
    assert r["centro"][3] == 0, "o centro de Goiânia deve ficar visível"
    assert r["aparecida"][3] == 255 and r["longe"][3] == 255, "fora de Goiânia deve ficar cinza"
    assert r["aparecida"][:3] != r["longe"][:3], "limítrofe e 'resto' têm tons de cinza diferentes"
    assert r["topo"], "a máscara precisa ser a camada de cima"


def test_fora_de_goiania_so_indica_o_territorio(mapa):
    mapa.evaluate("bussola.identificar.emPonto({lon: -49.2469, lat: -16.8198, alt: NaN})")
    assert mapa.text_content("#ficha-titulo") == "Aparecida de Goiânia"
    assert "apenas de Goiânia" in mapa.text_content("#ficha-corpo")
    mapa.evaluate("bussola.identificar.fechar()")


def test_busca_sem_acento(mapa):
    mapa.fill("#busca", "jardim america")
    mapa.wait_for_selector("#resultados .item")
    assert "Jardim América" in mapa.text_content("#resultados")
    mapa.fill("#busca", "avenida anhanguera")
    mapa.wait_for_function("document.querySelector('#resultados').textContent.includes('Anhangüera')", timeout=30_000)
    mapa.fill("#busca", "-16.6816, -49.2556")
    mapa.wait_for_function("document.querySelector('#resultados').textContent.includes('Coordenadas')")
    mapa.fill("#busca", "")
    mapa.keyboard.press("Escape")


def test_identificar_lote(mapa):
    mapa.evaluate("bussola.globo.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(-49.27162, -16.68505, 1500) })")
    mapa.evaluate("bussola.identificar.emPonto({lon: -49.27162, lat: -16.68505, alt: NaN})")
    mapa.wait_for_function("!document.querySelector('#ficha-corpo .carregando')", timeout=60_000)
    titulo, sub, corpo = mapa.text_content("#ficha-titulo"), mapa.text_content("#ficha-subtitulo"), mapa.text_content("#ficha-corpo")
    assert "Consultando" not in titulo
    assert "Quadra" in sub and "Oeste" in sub and "S Oeste" not in sub and "Cadastro imobiliário" in corpo, (sub, corpo[:300])  # 1.104: o bairro fica no alto
    mapa.evaluate("bussola.identificar.fechar()")


def test_selecao_pela_altura_bairro_e_quadra(mapa):
    """Acima de 5 km o clique seleciona o bairro inteiro (nome do bairro e o levantamento dele, sem "Marcar");
    de 5 km a 2,5 km, a quadra."""
    r = mapa.evaluate("""async () => {
      const id = bussola.identificar, cam = bussola.globo.camera, txt = (s) => document.querySelector(s).textContent;
      const espera = () => new Promise((ok) => { const f = () => (document.querySelector('#ficha-corpo .carregando') || txt('#ficha-titulo') === 'Consultando…' ? setTimeout(f, 200) : ok()); setTimeout(f, 300); });
      cam.setView({ destination: Cesium.Cartesian3.fromDegrees(-49.2856, -16.7077, 7000) });
      await id.emPonto({ lon: -49.2856, lat: -16.7077, alt: NaN }); await espera();
      const bairro = { titulo: txt('#ficha-titulo'), corpo: txt('#ficha-corpo'), marcar: [...document.querySelectorAll('#ficha-corpo button')].some((b) => b.textContent === 'Marcar') };
      cam.setView({ destination: Cesium.Cartesian3.fromDegrees(-49.2856, -16.7077, 3500) });
      await id.emPonto({ lon: -49.2856, lat: -16.7077, alt: NaN }); await espera();
      const quadra = txt('#ficha-titulo');
      id.fechar();
      return { bairro, quadra };
    }""")
    b = r["bairro"]
    assert b["titulo"] == "Jardim América" and not b["marcar"], b["titulo"]
    for item in ("Quadras", "Lotes", "Praças", "Escolas", "Igrejas", "Supermercados", "Condomínios"):
        assert item in b["corpo"], (item, b["corpo"][:400])
    assert r["quadra"].startswith("Quadra "), r


def test_drenagem_pluvial(mapa):
    """Camadas → Drenagem Pluvial: base própria da A.M.C. (bocas de lobo, galerias, pontos de inspeção e análises)."""
    r = mapa.evaluate("""async () => {
      const d = bussola.drenagem;
      // 1.65: nada vem marcado; o teste marca a Coleta, a Galeria, a inspeção e o despejo
      Object.assign(d.opcoes, { bocas: true, simples: true, grelha: true, combinada: true, ruins: true, rede: true, pocos: true, lancamentos: true });
      bussola.camadas.ligar('drenagem', true);
      await d.carregar(); await new Promise((ok) => setTimeout(ok, 300));
      const b = d.bocas.find((x) => x.origem.startsWith('PDDU + '));
      const lon = b.v[0], lat = b.v[1];
      bussola.globo.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(lon, lat, 1200) });
      const clicou = d.aoClicar({ lon, lat, alt: NaN });
      const titulo = document.querySelector('#ficha-titulo').textContent, corpo = document.querySelector('#ficha-corpo').textContent;
      const camada = !!d.camada, eleicaoIntacta = bussola.camadas.grupo('drenagem').independente;
      bussola.identificar.fechar(); bussola.camadas.ligar('drenagem', false);
      return { bocas: d.bocas.length, rede: d.rede.length, clicou, titulo, corpo, camada, eleicaoIntacta, desligou: !d.camada };
    }""")
    assert r["bocas"] > 30000 and r["rede"] > 50000, r
    assert r["clicou"] and r["titulo"].startswith("Boca de lobo") and "PDDU-GYN" in r["corpo"] and "Logradouro" in r["corpo"], r
    assert r["camada"] and r["desligou"] and r["eleicaoIntacta"], r


def test_geo360_atualizacao(mapa):
    """1.40: "Serviços Públicos" (dados do Geo360) mostra os equipamentos; a Planta de Valores (Edificações) e o Risco
    Geológico (Meio Ambiente) passam a usar a versão 2016-2025; condomínios entram na ficha do lote."""
    r = mapa.evaluate("""async () => {
      const g = bussola.geo360, cam = bussola.camadas;
      cam.ligar('comercio', true); await g.carregar(); await new Promise((ok) => setTimeout(ok, 300));
      const eq = g.equipamentos.some((e) => e.t === 'gcm') && g.equipamentos.some((e) => e.t === 'cultura') && g.equipamentos.some((e) => e.t === 'assist');
      const titulo = cam.grupo('comercio').titulo;
      const meio = cam.grupo('meio'); meio.fontes.find((f) => f.tema.chave === 'Mapa_MeioAmbiente').sel.add(14); cam.ligar('meio', true); cam._aplicar('Mapa_MeioAmbiente');
      await new Promise((ok) => setTimeout(ok, 1500));
      const R = 6378137, paraLon = (x) => (x / R) * (180 / Math.PI), paraLat = (y) => (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * (180 / Math.PI);
      const rk = g.risco[0], rlon = paraLon(rk.centro[0]), rlat = paraLat(rk.centro[1]);
      bussola.globo.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(rlon, rlat, 1500) });
      const clicouRisco = g.aoClicar({ lon: rlon, lat: rlat, alt: NaN });
      const corpoRisco = document.querySelector('#ficha-corpo').textContent;
      const riscoNoMeio = g.externo.risco && ![...cam._desenhadas('Mapa_MeioAmbiente')].includes(14);
      const cond = await g.condominioEm(paraLon(g.condominios[0].centro[0]), paraLat(g.condominios[0].centro[1]));
      bussola.identificar.fechar(); cam.ligar('meio', false); cam.ligar('comercio', false);
      return { titulo, eq, eqN: g.equipamentos.length, pv: g.planta.length, clicouRisco, corpoRisco, riscoNoMeio, cond: !!cond, desligou: !g.camada };
    }""")
    assert r["titulo"] == "Comércio e Serviços" and r["eq"] and r["eqN"] > 50 and r["pv"] > 1000, r
    assert r["clicouRisco"] and ("risco" in r["corpoRisco"].lower() or "Grau" in r["corpoRisco"]) and r["riscoNoMeio"], r
    assert r["cond"] and r["desligou"], r


def test_acionamento_so_sobe(mapa):
    """1.90: marcador liga subtítulo e título; subtítulo liga o título; título e subtítulo não ligam nada abaixo; nada se desliga."""
    r = mapa.evaluate("""async () => {
      await bussola.camadas.montarTodos();
      const q = (s) => document.querySelector(`#lista-camadas ${s}`), caixas = [...document.querySelectorAll('#lista-camadas input[type=checkbox]')];
      const lig = () => caixas.filter((c) => c.checked).length, base = lig(), out = [], C = bussola.camadas;
      const clicar = (s) => { q(s).click(); out.push(lig() - base); };
      const E = '.tema[data-chave=edificacoes] ', S = '.tema[data-chave=comercio] ';
      clicar(E + '.tema-liga'); clicar(E + '[data-sub="Imóveis Particulares"] .titulo-sub input'); // só eles
      clicar(E + 'input[data-prop=vazios]'); clicar(E + 'input[data-prop=verdes]');                 // +1; +2 (item e subtítulo)
      clicar(S + 'input[data-prop=gcm]'); clicar(S + '[data-sub="Saúde"] input[data-id]');           // +3; +2
      const ligado = [C.itemLigado('edificacoes', 'vazios'), C.itemLigado('edificacoes', 'verdes'), C.itemLigado('comercio', 'gcm')];
      clicar(E + 'input[data-prop=verdes]'); // desliga só ele
      for (const c of caixas) if (c.checked) c.click();
      return { out, ligado };
    }""")
    assert r["out"] == [1, 2, 3, 5, 8, 10, 9] and all(r["ligado"]), r


def test_itens_proprios_nao_param_o_mapa(mapa):
    """1.91: Templos, Grande Equipamento e Unidades Territoriais devolviam o bloco fora do formato e o globo parava de desenhar."""
    r = mapa.evaluate("""async () => {
      await bussola.camadas.montarTodos(); const erros = [], cena = bussola.globo.cena;
      const tirar = cena.renderError.addEventListener((c, e) => erros.push(String(e)));
      bussola.globo.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(-49.285, -16.708, 2500) });
      const itens = ['templos', 'grande', 'escolaPart', 'verdes', 'vazios'].map((k) => document.querySelector(`#lista-camadas input[data-prop=${k}]`)).concat(document.querySelector('.tema[data-chave=legislacao] .tema-especial input'));
      let marcados = 0; // um de cada vez: o ambiente de teste desenha sem placa de vídeo
      for (const c of itens) { c.click(); marcados += c.checked; for (let i = 0; i < 8; i++) { cena.requestRender(); await new Promise((ok) => setTimeout(ok, 250)); } c.click(); }
      for (const c of document.querySelectorAll('#lista-camadas input:checked')) c.click();
      await new Promise((ok) => setTimeout(ok, 1500)); tirar();
      return { erros, n: itens.length, marcados };
    }""")
    assert r["erros"] == [] and r["marcados"] == r["n"] == 6, r


def test_cadastro_do_lote_por_conta(mapa):
    """1.91: cadastro da Associação salvo por login, sem senha; muda a finalidade do lote; WhatsApp e telefone com o seu endereço."""
    r = mapa.evaluate("""async () => {
      const m = { ...await import('./js/cadastrolote.js'), ...await import('./js/painellote.js') }, lv = bussola.levantamento; await lv.mostrarBairros();
      const l = lv.dados.lotes.find((x) => x.f === 'Residencial'), k = `${lv.dados.bairros[l.b]}|${l.q}|${l.l}`;
      await lv.cadastro.salvar(k, { uso: 'comercial', org: 'individual', ocupantes: [{ tipo: 'comercial', loja: '<b>x</b>', tel: '62988887777', zap: true }, { nome: 'Y', tel: '6232510000' }] });
      const f = l.f, outro = new m.CadastroAssociacao('outra').de(k), mesmo = !!new m.CadastroAssociacao(lv.cadastro.login).de(k);
      const no = m.quadroDoLote({ cadastro: lv.cadastro, chave: k, extra: {} });
      const ver = () => [...no.querySelectorAll('a')].map((a) => a.getAttribute('href')), links = ver();
      const caixas = no.querySelectorAll('input,textarea,select').length, html = !!no.querySelector('b');
      lv.cadastro.lotes = {}; localStorage.removeItem(lv.cadastro.chave); lv.aplicarCadastro(); lv.mostrar = false; lv.redesenhar();
      links.sort(); return { f, volta: l.f, outro, mesmo, links, caixas, html };
    }""")
    assert r["f"] == "Comercial" and r["volta"] == "Residencial" and r["outro"] is None and r["mesmo"], r
    assert r["links"] == ["https://wa.me/5562988887777", "tel:+556232510000", "tel:+5562988887777"] and r["caixas"] == 0 and not r["html"], r


def test_painel_do_lote_ficha_e_maquete(mapa):
    """1.104: ficha corrida só em texto; maquete só em condomínio com mais de 4 unidades, o andar na mesma linha e sem alargar o painel."""
    r = mapa.evaluate("""async () => {
      const { unidadesDoLote, linhasDaFachada, lerUnidade, quadroDoLote } = await import('./js/painellote.js'), lv = bussola.levantamento;
      await lv.mostrarBairros(); await lv.detalhes();
      const le = ['Apartamento 1204', 'APTO 101 BL-B', 'AP101BX03', 'AP-2A2', 'SL 03'].map((x) => { const u = lerUnidade(x); return [u.tipo, u.rot, u.andar, u.bloco]; });
      const abrir = async (l) => { document.querySelector('#ficha-corpo').textContent = ''; lv.abrirLote(l);
        for (let i = 0; i < 160 && !document.querySelector('#ficha-corpo .pl-rodape'); i++) await new Promise((o) => setTimeout(o, 150));
        const c = document.querySelector('#ficha'), q = c.querySelector('.pl-quadro');
        return { modo: q.dataset.modo, largura: c.getBoundingClientRect().width, janelas: q.querySelectorAll('.pl-janela').length, tag: c.querySelector('.pl-tag').textContent, aviso: /🔒|senha|[Ll]ibere/.test(c.textContent), caixas: c.querySelectorAll('input,textarea,select').length, um: c.querySelectorAll('.pl-imobiliario').length }; };
      const un = (l) => unidadesDoLote(lv.extraDeIndice(l.i)), todos = lv.dados.lotes;
      const predio = todos.find((l) => l.f === 'Condomínio residencial' && un(l).length === 32), casa = todos.find((l) => l.f === 'Residencial'), pequeno = todos.find((l) => /^Condomínio/.test(l.f) && un(l).length === 4);
      const P = await abrir(predio), andar = linhasDaFachada(un(predio)).every((x) => x.un.every((u) => u.andar === x.andar) || x.andar === null), C = await abrir(casa), Q = await abrir(pequeno);
      // cadastro de uma unidade pelos botões coloridos
      const cad = { lotes: {}, de(k) { return this.lotes[k] || null; }, situacaoDrive: '', async salvar(k, v) { this.lotes[k] = { ...v, em: '2027-01-01' }; } };
      const no = quadroDoLote({ cadastro: cad, chave: 'k', extra: lv.extraDeIndice(predio.i), unidades: un(predio), condominio: true }); document.body.append(no);
      no.querySelector('.pl-janela:not(.com)').click(); await new Promise((o) => setTimeout(o, 30)); [...no.querySelectorAll('[data-sec=unidade] .pl-acao')].find((b) => b.textContent === 'Cadastrar').click(); await new Promise((o) => setTimeout(o, 30));
      const botoes = [...no.querySelectorAll('.pl-form .pl-opcoes button')].map((b) => b.textContent), icones = no.querySelectorAll('.pl-form .pl-opcoes i svg').length;
      no.querySelector('[data-valor=inquilino]').click(); no.querySelector('[data-campo=tipo][data-valor=misto]').click();
      const nome = [...no.querySelectorAll('.cl-campo')].find((x) => /morador/.test(x.textContent)).querySelector('input'); nome.value = 'Z'; nome.dispatchEvent(new Event('input'));
      no.querySelector('.pl-fim .destaque').click(); await new Promise((o) => setTimeout(o, 50));
      const o = structuredClone(cad.lotes.k.ocupantes), marcas = [...no.querySelector('.pl-sec[data-sec^=o]').querySelectorAll('.pl-marca')].map((x) => x.textContent), caixas = no.querySelectorAll('input,textarea,select').length, salvo = /✓ Salvo/.test(no.textContent);
      // trocar de unidade com a edição aberta guarda o que já foi escrito
      const livres = () => [...no.querySelectorAll('.pl-janela:not(.com)')]; livres()[0].click(); await new Promise((o) => setTimeout(o, 30)); no.editar(); await new Promise((o) => setTimeout(o, 30));
      const escrito = no.querySelector('.pl-form input'); escrito.value = 'W'; escrito.dispatchEvent(new Event('input', { bubbles: true })); livres()[2].click(); await new Promise((o) => setTimeout(o, 60));
      const trocou = cad.lotes.k.ocupantes.some((x) => x.nome === 'W') && !no.querySelector('.pl-form'); no.remove();
      // administração: o ocupante geral já salvo volta para edição, sem formulário em branco
      cad.lotes.g = { uso: '', org: 'condominio', obs: '', ocupantes: [{ tipo: 'residencial', un: '', nome: 'Síndico Y', tel: '', vinc: '' }, { tipo: 'residencial', un: un(predio)[0].nome, nome: '', tel: '', vinc: '' }] };
      const ng = quadroDoLote({ cadastro: cad, chave: 'g', extra: lv.extraDeIndice(predio.i), unidades: un(predio), condominio: true }); document.body.append(ng); ng.editar(); await new Promise((o) => setTimeout(o, 30));
      const geral = [...ng.querySelectorAll('.pl-form input')].filter((x) => x.value === 'Síndico Y').length; ng.querySelector('.pl-fim .destaque').click(); await new Promise((o) => setTimeout(o, 50)); const gravados = cad.lotes.g.ocupantes.length; ng.remove();
      // duas unidades com o mesmo nome no lote: o cadastro fica na inscrição escolhida
      const iguais = [...Array(5)].map((_, k) => ({ ...lerUnidade(k < 2 ? 'Apartamento 201' : `Apartamento 30${k}`), insc: `9${k}`, area: 50, cnpjs: [] }));
      const nd = quadroDoLote({ cadastro: cad, chave: 'd', extra: null, unidades: iguais, condominio: true }); document.body.append(nd); nd.editar({ ...iguais[1], ocup: [] }); await new Promise((o) => setTimeout(o, 30));
      const nm = [...nd.querySelectorAll('.cl-campo')].find((x) => /morador/.test(x.textContent)).querySelector('input'); nm.value = 'D'; nm.dispatchEvent(new Event('input')); nd.querySelector('.pl-fim .destaque').click(); await new Promise((o) => setTimeout(o, 50));
      const insc = cad.lotes.d.ocupantes.map((o) => o.insc); nd.editar({ ...iguais[0], ocup: [] }); await new Promise((o) => setTimeout(o, 30)); const outra = [...nd.querySelectorAll('.pl-form input')].some((x) => x.value === 'D'); nd.remove(); bussola.identificar.fechar(); lv.mostrar = false; lv.redesenhar();
      return { caixas, salvo, trocou, insc, outra, geral, gravados, le, P, C, Q, andar, botoes, icones, o, org: cad.lotes.k.org, marcas };
    }""")
    assert r["le"] == [["Apartamento", "1204", 12, ""], ["Apartamento", "101", 1, "B"], ["Apartamento", "101", 1, ""], ["Apartamento", "2A2", None, ""], ["Sala", "03", None, ""]], r["le"]
    assert r["P"]["modo"] == "fachada" and r["P"]["janelas"] == 32 and r["andar"], r
    assert r["C"]["modo"] == r["Q"]["modo"] == "quadra" and r["C"]["tag"] == "Residencial", r
    assert r["P"]["largura"] == r["C"]["largura"] == 348 and not any(r[k]["aviso"] or r[k]["caixas"] for k in "PCQ") and all(r[k]["um"] == 1 for k in "PCQ"), r
    assert r["caixas"] == 0 and r["salvo"] and r["trocou"], r  # ao salvar, a caixa some e fica só o texto
    assert r["botoes"] == ["Proprietário", "Inquilino", "Morador", "Comerciante", "Misto"] and r["icones"] == 5, r
    assert len(r["o"]) == 1 and r["o"][0]["vinc"] == "inquilino" and r["o"][0]["tipo"] == "misto" and r["org"] == "condominio" and r["marcas"] == ["Misto", "Inquilino"], r
    assert r["insc"] == ["91"] and not r["outra"], r
    assert r["geral"] == 1 and r["gravados"] == 2, r  # a unidade só com o número continua no cadastro


def test_ficha_edita_na_linha_e_volta_a_texto(mapa):
    """1.104: responsável separado da empresa; proprietário com a caixa só na edição; vago e abandonado viram Desocupado."""
    r = mapa.evaluate("""async () => {
      const { quadroDoLote } = await import('./js/painellote.js'), { finalidadeDe, sugestao } = await import('./js/cadastrolote.js'), lv = bussola.levantamento; await lv.mostrarBairros();
      const cad = { lotes: {}, de(k) { return this.lotes[k] || null; }, async salvar(k, v) { this.lotes[k] = { ...v, em: '2027-01-02' }; } }, nota = { v: '', valor() { return this.v; }, salvar(x) { this.v = x; } };
      const emp = { CNPJ: '11.222.333/0001-44', 'Nome fantasia': 'LOJA X', 'Razão social': 'X LTDA', 'Descrição do CNAE': 'Bares', 'Sócios (Receita Federal)': 'FULANA (Sócio-Administrador)' }, extra = { finalidade: 'Comercial', colunas: [], valores: [], empresas: [emp] };
      const donos = [{ INSCRICAO: '1', PROPRIETAR: 'DONO INVENTADO', CPF_CNPJ: '000', _k: 0 }]; let corrigido = null;
      const q = quadroDoLote({ cadastro: cad, chave: 'k', extra, donos, aoSalvarDono: (g, v) => { corrigido = v; Object.assign(g[0], v); } }); document.body.append(q);
      const caixas = () => q.querySelectorAll('input,textarea,select').length, sec = (k) => q.querySelector(`[data-sec="${k}"]`), escreve = (i, v) => { i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); }, espera = () => new Promise((o) => setTimeout(o, 30));
      const antes = [caixas(), sec('dono0').textContent, [...q.querySelectorAll('.pl-sec')].map((s) => s.querySelector('h3').textContent)];
      q.editar(); await espera(); const abriu = caixas(); escreve(q.querySelector('.pl-form input'), 'Sicrana'); // mudar de linha guarda o que foi escrito
      [...sec('dono0').querySelectorAll('.pl-acao')].find((b) => b.textContent === 'Editar').click(); await espera(); const guardou = cad.lotes.k.ocupantes.find((o) => o.resp)?.nome;
      escreve(sec('dono0').querySelector('input'), 'DONA CORRIGIDA'); q.querySelector('.pl-fim .destaque').click(); await espera();
      const depois = [caixas(), /DONA CORRIGIDA/.test(sec('dono0').textContent), /✓ Salvo/.test(q.textContent)], reg = cad.lotes.k; q.remove();
      const s = quadroDoLote({ notas: { tipo: { ...nota, opcoes: ['Comercial'] }, morador: nota } }); document.body.append(s); [...s.querySelectorAll('.pl-acao')][0].click(); await espera(); escreve(s.querySelector('textarea'), 'Anotado'); s.querySelector('.pl-fim .destaque').click(); await espera();
      const semConta = [s.querySelectorAll('textarea').length, s.querySelector('.pl-nota').textContent]; s.remove();
      const dois = quadroDoLote({ ocupantes: [{ tipo: 'residencial', nome: 'Ana Inventada' }], donos: [{ INSCRICAO: '1', PROPRIETAR: 'ANA INVENTADA' }, { INSCRICAO: '1', PROPRIETAR: 'BRUNO INVENTADO' }] }).textContent; // dois donos: só o que já aparece não se repete
      const nomes = lv.dados.finalidades.map((f) => f.nome), lotes = lv.dados.lotes.filter((l) => l.f === 'Desocupado').length; lv.mostrar = false; lv.redesenhar();
      return { antes, abriu, guardou, depois, corrigido: corrigido.PROPRIETAR, empresas: reg.ocupantes.map((o) => o.cnpj || ''), auto: reg.auto, uso: reg.uso, semConta, dois: [/BRUNO INVENTADO/.test(dois), /ANA INVENTADA/.test(dois)], nomes, lotes, velho: ['vago', 'abandonado', 'religioso'].map((uso) => finalidadeDe({ uso })), sug: ['Abandonado', 'Religioso'].map((finalidade) => sugestao({ finalidade }).uso) };
    }""")
    assert r["antes"][0] == 0 and "Proprietário" in r["antes"][1] and r["antes"][2] == ["Responsável pelo lote", "Empresa"], r
    assert r["abriu"] > 2 and r["guardou"] == "Sicrana" and r["depois"] == [0, True, True] and r["corrigido"] == "DONA CORRIGIDA", r
    assert r["empresas"] == ["11.222.333/0001-44", ""] and r["auto"] and r["uso"] == "", r  # o cadastro do responsável não muda o tipo do lote
    assert r["semConta"] == [0, "Anotado"] and r["dois"] == [True, False], r
    assert not {"Lote vago", "Abandonado"} & set(r["nomes"]) and r["nomes"].count("Desocupado") == 1 and r["lotes"] == 297, r  # 239 vagos, 14 abandonados e 44 sem cadastro nenhum
    assert r["velho"] == ["Desocupado", "Desocupado", "Religioso"] and r["sug"] == ["vago", "religioso"], r


def test_empresa_mostra_o_essencial_e_abre_o_resto(mapa):
    """1.105: nome fantasia, CNPJ, área, administrador e contato à vista; o resto só em "Mais informações", que fecha de novo."""
    r = mapa.evaluate("""async () => {
      const { quadroDoLote } = await import('./js/painellote.js'), { definirChave } = await import('./js/banco-nucleo.js'); await definirChave(new Uint8Array(32)); // como se o cofre estivesse aberto
      const e = { CNPJ: '11.222.333/0001-44', 'Nome fantasia': 'LOJA X', 'Razão social': 'X LTDA', 'Área do comércio': 'Alimentação', 'Descrição do CNAE': 'Bares', 'Início da atividade': '01/01/2020', Porte: 'Microempresa', 'Matriz/filial': 'Filial', Telefone: '(62) 3000-0000', 'E-mail': 'x@exemplo.com', 'Sócios (Receita Federal)': 'FULANA INVENTADA (Sócio-Administrador); BELTRANO INVENTADO (Sócio)' };
      const q = quadroDoLote({ extra: { finalidade: 'Comercial', colunas: [], valores: [], empresas: [e] } }); document.body.append(q);
      const pares = (d) => Object.fromEntries([...d.children].map((x) => [x.children[0].textContent, x.children[1].textContent])), [dd, mais] = q.querySelectorAll('.pl-dados'), b = q.querySelector('[aria-expanded]'), v = () => [mais.checkVisibility(), b.textContent, b.getAttribute('aria-expanded')];
      const r = { nome: q.querySelector('.pl-nome').textContent, dados: pares(dd), mais: pares(mais), passos: [v()] }; b.click(); r.passos.push(v()); b.click(); r.passos.push(v()); q.remove(); await definirChave(null); return r;
    }""")
    assert r["nome"] == "LOJA X" and list(r["dados"]) == ["CNPJ", "Área", "Administrador", "Contato"] and r["dados"]["Administrador"] == "FULANA INVENTADA", r
    assert "3000-0000" in r["dados"]["Contato"] and "x@exemplo.com" in r["dados"]["Contato"], r
    assert {"Razão social", "Atividade", "Sócios", "Abertura", "Porte", "Tipo", "Vínculo"} == set(r["mais"]) and "BELTRANO" in r["mais"]["Sócios"], r
    assert r["passos"] == [[False, "Mais informações", "false"], [True, "Ocultar", "true"], [False, "Mais informações", "false"]], r


def test_lote_sem_contato_de_responsavel_fica_branco(mapa):
    """1.107: sem contato de responsável o lote é "Não identificado" (branco) e a ficha mantém o tipo; com telefone no cadastro a cor volta."""
    r = mapa.evaluate("""async () => {
      const lv = bussola.levantamento, antes = structuredClone(lv.cadastro.lotes); await lv.mostrarBairros(); await lv.detalhes();
      const d = lv.dados, l = d.lotes.find((x) => x.f === 'Não identificado' && x.tipo === 'Residencial'), k = lv.extraDeIndice(l.i).chave, n = (f) => d.finalidades.find((x) => x.nome === f).n;
      const r = { brancos: n('Não identificado'), certo: d.lotes.filter((x) => x.f === 'Não identificado').length, cor: lv.cor[l.f], velhos: d.lotes.filter((x) => x.f === 'Não identificado' && x.tipo === 'Desocupado').length, tipo: lv.extraDeIndice(l.i).finalidade };
      document.querySelector('#ficha-corpo').textContent = ''; lv.abrirLote(l);
      for (let i = 0; i < 100 && !document.querySelector('#ficha-corpo .pl-rodape'); i++) await new Promise((o) => setTimeout(o, 100));
      r.tag = document.querySelector('#ficha .pl-tag').textContent;
      lv.cadastro.lotes = { ...antes, [k]: { uso: '', ocupantes: [{ nome: 'Ana Inventada', resp: true }] } }; lv.aplicarCadastro(); r.soNome = l.f;
      lv.cadastro.lotes[k].ocupantes[0].tel = '62990000000'; lv.aplicarCadastro(); r.comTel = l.f;
      lv.cadastro.lotes = antes; lv.aplicarCadastro(); r.volta = l.f; bussola.identificar.fechar(); lv.mostrar = false; lv.redesenhar(); return r;
    }""")
    assert 3000 < r["brancos"] == r["certo"] and r["cor"] == "#FFFFFF" and r["velhos"] == 0 and r["tipo"] == "Residencial", r
    assert r["tag"] == "Não identificado · Residencial" and [r["soNome"], r["comTel"], r["volta"]] == ["Não identificado", "Residencial", "Não identificado"], r


def test_telefone_e_whatsapp_sao_dois_campos(mapa):
    """1.108: telefone e WhatsApp separados no cadastro; o WhatsApp informado abre a conversa e o celular não é dado como confirmado."""
    r = mapa.evaluate("""async () => {
      const { quadroDoLote } = await import('./js/painellote.js'), { definirChave } = await import('./js/banco-nucleo.js'); await definirChave(new Uint8Array(32)); // como se o cofre estivesse aberto
      const cad = { lotes: {}, de(k) { return this.lotes[k] || null; }, async salvar(k, v) { this.lotes[k] = { ...v, em: '2027-01-02' }; } }, espera = () => new Promise((o) => setTimeout(o, 30));
      const emp = { CNPJ: '11.222.333/0001-44', 'Nome fantasia': 'LOJA X', 'Razão social': 'X LTDA', Telefone: '(62) 990000002; (62) 30000001', WhatsApp: '(62) 30000001', 'Site e redes': 'https://wa.me/5562990000009' }, extra = { finalidade: 'Comercial', colunas: [], valores: [], empresas: [emp] };
      const q = quadroDoLote({ cadastro: cad, chave: 'k', extra }); document.body.append(q);
      const links = (s) => [...q.querySelectorAll(`[data-sec="${s}"] .pl-fone`)].map((f) => [...f.children].map((x) => `${x.textContent} ${x.getAttribute('href')}`)), botao = (tx) => [...q.querySelectorAll('.pl-form button')].find((b) => b.textContent === tx);
      const r = { empresa: links('o0'), ddd: [...quadroDoLote({ ocupantes: [{ tipo: 'residencial', nome: 'Ana', tel: '62991234567', whats: '11991234567' }] }).querySelectorAll('.pl-fone')].map((x) => x.firstChild.textContent) };
      q.editar(); await espera(); const [tel, zap] = q.querySelectorAll('.pl-form input[type=tel]'), escreve = (i, v) => { i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change')); };
      const mesmo = botao('Usar o mesmo número do telefone'); r.antes = mesmo.hidden; escreve(tel, '3000'); r.aviso = q.querySelector('.pl-aviso').textContent; escreve(tel, '62 3000-0005'); r.oferece = !mesmo.hidden; mesmo.click(); r.igual = zap.value; r.some = mesmo.hidden;
      escreve(zap, '62 99000-0006'); botao('Salvar').click(); await espera(); r.resp = links('resp'); const o = cad.lotes.k.ocupantes.find((x) => x.resp); r.gravado = [o.tel, o.whats, 'zap' in o];
      cad.lotes.k = { auto: true, ocupantes: [{ tipo: 'comercial', loja: 'LOJA X', cnpj: emp.CNPJ, tel: '62990000002', zap: true }, { tipo: 'residencial', nome: 'Ana', tel: '62990000007', zap: true, resp: true }] }; // cadastro de antes da 1.108
      const v = quadroDoLote({ cadastro: cad, chave: 'k', extra: { ...extra, empresas: [{ ...emp, WhatsApp: '', 'Site e redes': '' }] } }); r.velho = [...v.querySelectorAll('a')].map((a) => a.textContent); q.remove(); await definirChave(null);
      const c = quadroDoLote({ cadastro: cad, chave: 'k', extra }); document.body.append(c); c.editar(); await espera(); const obs = [...c.querySelectorAll('.pl-form input')].pop(); obs.value = 'nota'; obs.dispatchEvent(new Event('input', { bubbles: true })); // cofre fechado: a marca antiga não vira confirmação
      [...c.querySelectorAll('.pl-form button')].find((b) => b.textContent === 'Salvar').click(); await espera(); const ana = cad.lotes.k.ocupantes.find((x) => x.nome === 'Ana'); r.fechado = [ana.obs, ana.zap, ana.whats ?? null, c.querySelector('[data-sec=resp] .pl-fone').textContent]; c.remove(); return r;
    }""")
    assert r["fechado"] == ["nota", True, None, "(62) 99000-0007WhatsApp?"], r
    assert r["empresa"] == [["(62) 3000-0001 https://wa.me/556230000001", "Ligar tel:+556230000001"], ["(62) 99000-0009 https://wa.me/5562990000009", "Ligar tel:+5562990000009"],
                            ["(62) 99000-0002 tel:+5562990000002", "WhatsApp? https://wa.me/5562990000002"]], r
    assert r["ddd"] == ["(11) 99123-4567", "(62) 99123-4567"], r  # o mesmo final com outro DDD é outro número
    assert r["antes"] and "incompleto" in r["aviso"] and r["oferece"] and r["igual"] == "(62) 3000-0005" and r["some"], r
    assert r["gravado"] == ["6230000005", "62990000006", False] and r["resp"] == [["(62) 99000-0006 https://wa.me/5562990000006", "Ligar tel:+5562990000006"], ["(62) 3000-0005 tel:+556230000005"]], r
    assert r["velho"] == ["(62) 99000-0007", "Ligar", "(62) 99000-0002", "WhatsApp?", "(62) 3000-0001"], r  # o que só veio da Receita não é afirmado


def test_associado_acende_a_estrela_do_lote(mapa):
    """1.101: "Associado" no painel grava no cadastro da conta e põe a estrela no mapa; outro clique tira; desligar a Associação limpa."""
    r = mapa.evaluate("""async () => {
      const { unidadesDoLote } = await import('./js/painellote.js'), lv = bussola.levantamento, espera = (f) => new Promise((ok) => { let n = 0; const v = () => (f() || n++ > 100 ? ok() : setTimeout(v, 100)); v(); });
      const antes = structuredClone(lv.cadastro.lotes), nos = () => document.querySelectorAll('#estrelas .estrela').length, out = {};
      await lv.mostrarBairros(); await lv.detalhes();
      const un = (l) => unidadesDoLote(lv.extraDeIndice(l.i)), todos = lv.dados.lotes, emp = (l) => lv.extraDeIndice(l.i).empresas.length;
      const casos = { casa: todos.find((l) => l.f === 'Residencial' && !emp(l)), vago: todos.find((l) => l.f === 'Desocupado' && !emp(l)), loja: todos.find((l) => l.f === 'Comercial' && emp(l) === 3), predio: todos.find((l) => l.f === 'Condomínio residencial' && un(l).length === 32) };
      for (const [k, l] of Object.entries(casos)) {
        document.querySelector('#ficha-corpo').textContent = ''; lv.abrirLote(l); await espera(() => document.querySelector('#ficha-corpo .pl-rodape'));
        const chave = lv.extraDeIndice(l.i).chave, cor = l.f, q = document.querySelector('#ficha .pl-quadro'), conta = () => document.querySelector('#ficha .pl-res')?.textContent, nomes = conta();
        if (k === 'predio') { q.querySelector('.pl-janela').click(); await new Promise((o) => setTimeout(o, 30)); }
        const b = () => q.querySelector('.pl-assoc'); b().click(); await espera(() => nos() === 1);
        const reg = lv.cadastro.de(chave); out[k] = { aceso: nos(), marcado: b().getAttribute('aria-pressed'), n: reg.ocupantes.filter((o) => o.assoc).length, mesmaCor: l.f === cor, blocos: conta() === nomes };
        if (k === 'predio') out[k].insc = !!reg.ocupantes[0].insc;
        if (k === 'casa') { lv.mostrar = false; lv.redesenhar(); out.desligada = nos(); lv.mostrar = true; lv.redesenhar(); }
        b().click(); await espera(() => nos() === 0); out[k].apagado = nos() === 0 && !lv.cadastro.de(chave).ocupantes.some((o) => o.assoc);
      }
      lv.cadastro.lotes = antes; lv.cadastro._local(); lv.aplicarCadastro(); bussola.identificar.fechar(); lv.mostrar = false; lv.redesenhar(); return out;
    }""")
    ok = {"aceso": 1, "marcado": "true", "n": 1, "mesmaCor": True, "blocos": True, "apagado": True}
    assert r == {"casa": ok, "vago": ok, "loja": ok, "predio": {**ok, "insc": True}, "desligada": 0}, r


def test_lote_de_camadas_abre_o_painel_do_lote(mapa):
    """1.98: cadastro tributário ligado em Camadas abre o mesmo painel do lote, com os dados da camada no fim."""
    r = mapa.evaluate("""async () => {
      const C = bussola.camadas; await C.montarTodos?.();
      const cx = C.grupo('legislacao').corpo.querySelector('input[data-tema="Mapa_Tributario_Web"][data-id="0"]'); cx.click(); await new Promise((o) => setTimeout(o, 400)); const ligada = C.ativos().some((a) => a.tema.chave === 'Mapa_Tributario_Web'); document.querySelector('#ficha-corpo').textContent = '';
      await bussola.identificar.emPonto({ lon: -49.2857, lat: -16.7077, alt: NaN });
      for (let i = 0; i < 120 && !/Tributário|Unidade Territorial/.test(document.querySelector('#ficha-corpo').textContent); i++) await new Promise((o) => setTimeout(o, 250));
      const x = document.querySelector('#ficha'), d = { ligada, painel: !!x.querySelector('.pl-quadro') && !!x.querySelector('.pl-rodape'), camada: /Unidade Territorial/.test(x.textContent), uso: /^\\D+$/.test(x.querySelector('.pl-tag')?.textContent || 'x'), aviso: /🔒/.test(x.textContent) };
      cx.click(); C.ligar('legislacao', false); bussola.identificar.fechar(); return d;
    }""")
    assert r == {"ligada": True, "painel": True, "camada": True, "uso": True, "aviso": False}, r


def test_temas_e_link(mapa):
    estado = mapa.evaluate("""() => {
      // 1.43: nada vem marcado; marca uma camada e liga o projeto
      const g = bussola.camadas.grupo('meio'); g.fontes[0].sel.add(11);
      bussola.camadas.ligar('meio', true);
      const ativos = bussola.camadas.ativos().map((a) => a.tema.chave).sort();
      const serie = bussola.camadas.serializar();
      bussola.camadas.ligar('meio', false); g.fontes[0].sel.delete(11);
      return { ativos, serie, depois: bussola.camadas.ativos().length };
    }""")
    assert "Mapa_MeioAmbiente" in estado["ativos"] and estado["serie"].startswith("meio:Mapa_MeioAmbiente="), estado
    assert estado["depois"] == 0


def test_camadas_organizadas_em_projetos(mapa):
    r = mapa.evaluate("""() => {
      const C = bussola.camadas, g = (k) => C.grupo(k);
      const fontes = (k) => g(k).fontes.map((f) => [f.tema.chave, [...f.folhas].sort((a, b) => a - b), f.sub]);
      return {
        ordem: C.grupos.map((x) => x.titulo).slice(0, 8),
        titulos: C.grupos.map((x) => x.titulo),
        eleitoral: fontes('eleitoral'), limites: fontes('legislacao').filter((f) => f[0] === 'Mapa_Limites'), edificacoes: fontes('edificacoes'),
        meio: fontes('meio'), uso: fontes('legislacao').filter((f) => /UsoDoSolo/.test(f[0])), zonas: fontes('legislacao'),
        texto: document.querySelector('#lista-camadas').textContent,
        lotesNaBusca: !!document.querySelector('#busca-opcoes #painel-lotes') && !!document.querySelector('#busca-opcoes #realce-liga'),
        semEdificiosNoTrilho: !document.querySelector('#trilho [data-painel=edificios]'),
        edificiosDesligados: !bussola.edificios.ativo && !bussola.edificios.primitiva,
      };
    }""")
    assert r["ordem"] == ["Base Cadastral", "Cadastro Imobiliário", "Comércio e Serviços", "Energia", "Saneamento", "Drenagem Pluvial", "Vias e Mobilidade", "Telecomunicação"], r["ordem"]  # 1.90
    assert "Zonas Municipais" not in r["titulos"] and "Pontos Notáveis" not in r["titulos"] and "PUAMA" not in r["titulos"]
    assert "Simplifica Goiânia – Uso do Solo" not in r["titulos"] and "Documentação de Bairros" not in r["titulos"]
    assert r["eleitoral"] == [["Mapa_Limites", [10], ""]] and all(10 not in f[1] for f in r["limites"]), r["limites"]
    temas_edif = [f[0] for f in r["edificacoes"]]
    # 1.39: Planta de Valores numa marcação só; Patrimônio Histórico e Regularização Fundiária como títulos;
    # equipamentos na Base Cadastral; documentação em Regulação e Arrecadação.
    # 1.41: Cadastro Imobiliário reúne edificações, patrimônio, regularização, documentação de bairros e uso do solo
    # 1.57: nova divisão do Cadastro Imobiliário (Circunscrição primeiro; Áreas Públicas, Imóveis Públicos, Áreas Particulares…)
    assert temas_edif[0] == "Mapa_Limites" and set(temas_edif) == {"Mapa_Limites", "Mapa_Edificios", "Mapa_PatrimonioHistorico", "Mapa_PontosNotaveis"}  # 1.90
    assert r["edificacoes"][0][1] == [3] and {"Mapa_Documentacao", "Mapa_OcupacaoIlegal", "Mapa_PontosNotaveis", "Mapa_Limites"} <= {f[0] for f in r["zonas"]}
    assert "Regulação e Zonas" in r["titulos"] and "Tributário" not in r["titulos"] and "Modelo Espacial (LC 171/2007)" not in r["titulos"]
    assert [f[0] for f in r["meio"]] == ["Mapa_MeioAmbiente", "Mapa_MeioAmbiente", "Mapa_MeioAmbiente", "Mapa_PUAMA"] and r["meio"][3][2] == "PUAMA"  # 1.56: Vegetação e Topografia
    assert any("UsoDoSolo" in f[0] for f in r["uso"])  # 1.57
    assert "Projetos" in r["texto"] and "Temas do portal" not in r["texto"] and "Outros temas do servidor" not in r["texto"]
    assert "CELG" not in r["texto"] and "SANEAGO" not in r["texto"]
    assert r["lotesNaBusca"] and r["semEdificiosNoTrilho"] and r["edificiosDesligados"], r


def test_servicos_viram_marcadores(mapa):
    r = mapa.evaluate("""async () => {
      const C = bussola.camadas, g = C.grupo('comercio'), f = g.fontes.find((x) => x.folhas.has(33));
      f.sel = new Set([33, 42]);            // Vapt Vupt (pontos) e Linhas de Ônibus (linhas)
      g.subLig = new Set(g.fontes.map((x) => x.sub)); // 1.79: subtítulos são portões
      C.ligar('comercio', true);
      await C._aplicarMarcadores(g);
      const S = bussola.servicos;
      const vapt = S.fonte.entities.values.filter((e) => e.show && e.servico?.camada.id === 33);
      const raster = C._desenhadas('Mapa_Acessibilidade');
      const cor = vapt[0].label.fillColor.getValue().toCssHexString();
      await bussola.trocarBase('mapa');
      const corMapa = vapt[0].label.fillColor.getValue().toCssHexString();
      await bussola.trocarBase('satelite');
      S.aoClicar({ id: vapt[0] });
      const ficha = document.querySelector('#ficha-titulo').textContent;
      bussola.identificar.fechar();
      C.ligar('comercio', false);
      await C._aplicarMarcadores(g);
      return { n: vapt.length, comNome: vapt.filter((e) => e.label).length, raster: [...raster], cor, corMapa, ficha,
               depois: S.fonte.entities.values.filter((e) => e.show).length, icone: !!vapt[0].billboard.image.getValue() };
    }""")
    assert r["n"] > 20 and r["comNome"] == r["n"] and r["icone"], r
    assert r["raster"] == [42], r
    assert r["cor"] == "#ffffff" and r["corMapa"] == "#111418", r
    assert r["ficha"] and r["depois"] == 0, r


def test_medicao_e_kml(mapa):
    kml = mapa.evaluate("""() => {
      const { medir, marcadores } = bussola;
      const C = (lon, lat) => ({ lon, lat, cartesiano: Cesium.Cartesian3.fromDegrees(lon, lat) });
      medir.iniciar('distancia'); medir.clique(C(-49.26, -16.68)); medir.clique(C(-49.25, -16.68)); medir.concluir();
      medir.iniciar('area'); [[-49.26, -16.68], [-49.25, -16.68], [-49.25, -16.69], [-49.26, -16.69]].forEach((p) => medir.clique(C(...p))); medir.concluir();
      const textos = medir.medidas.map((m) => m.texto);
      const k = marcadores.kml();
      medir.limpar();
      return { textos, k };
    }""")
    assert kml["textos"][0].endswith("km") and "1,0" in kml["textos"][0]      # ~1,07 km
    assert "ha" in kml["textos"][1] or "km²" in kml["textos"][1]
    assert "<LineString>" in kml["k"] and "<Polygon>" in kml["k"] and kml["k"].startswith("<?xml")


def test_satelite_em_outras_datas(mapa):
    """Datas anteriores do satélite (Esri Wayback) entram como fundo e voltam ao satélite atual (1.25.1: sem as ortofotos)."""
    r = mapa.evaluate("""async () => {
      const datas = bussola.globo.basesDisponiveis().filter((b) => b.tipo === 'historico');
      if (!datas.length) return { total: 0 };
      const alvo = datas[datas.length - 1].chave;            // a data mais antiga do satélite (Esri Wayback)
      const wayback = datas.filter((b) => b.chave.startsWith('sat-')).length;
      await bussola.trocarBase(alvo);
      const durante = { base: bussola.globo.chaveBase, seletor: document.querySelector('#satelite-data').value };
      await bussola.trocarBase('satelite');
      return { total: datas.length, wayback, alvo, durante, depois: bussola.globo.chaveBase,
               opcoes: document.querySelectorAll('#satelite-data option').length };
    }""")
    assert r["total"] >= 2 and r["wayback"] >= 3
    assert r["durante"]["base"] == r["alvo"] == r["durante"]["seletor"] and r["alvo"].startswith("sat-")
    assert r["depois"] == "satelite" and r["opcoes"] == r["total"] + 1


AXE = "https://cdn.jsdelivr.net/npm/axe-core@4.10.2/axe.min.js"


def _violacoes_graves(pagina):
    pagina.add_script_tag(url=AXE)
    return pagina.evaluate("""() => axe.run(document, { runOnly: { type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] } })
      .then((r) => r.violations.filter((v) => ['serious', 'critical'].includes(v.impact))
        .map((v) => `${v.id}: ${v.help} -> ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`))""")


def test_acessibilidade_sem_violacao_grave(mapa):
    """axe-core (WCAG 2.1 A/AA): vista inicial, painel, busca e ficha sem violações graves ou críticas."""
    assert _violacoes_graves(mapa) == []
    mapa.evaluate("bussola.abrirPainel('imagens')")
    mapa.fill("#busca", "jardim")
    mapa.wait_for_selector("#resultados .item")
    mapa.evaluate("bussola.identificar.emPonto({lon: -49.2469, lat: -16.8198, alt: NaN})")
    graves = _violacoes_graves(mapa)
    mapa.fill("#busca", "")
    mapa.keyboard.press("Escape")
    mapa.evaluate("bussola.identificar.fechar(); bussola.abrirPainel('imagens')")
    assert graves == []


def test_pagina_de_validacao(navegador, servidor):
    ctx = _contexto(navegador)
    pagina = ctx.new_page()
    pagina.goto(f"{servidor}/validacao.html")
    pagina.wait_for_function("window.validacao && window.validacao.fim", timeout=420_000)
    resumo = pagina.evaluate("({resumo: window.validacao.resumo, falhas: window.validacao.testes.filter((t) => t.estado === 'falha')})")
    ctx.close()
    assert resumo["resumo"]["total"] > 30
    assert resumo["falhas"] == [], resumo["falhas"]


# ------------------------------------------------ mapa desenhado e lotes
def test_fundos_sem_ortofotos_e_mapa_desenhado(mapa):
    r = mapa.evaluate("""async () => {
      const chaves = bussola.globo.basesDisponiveis().map((b) => b.chave);
      const barra = [...document.querySelectorAll('#epocas button')].map((b) => b.textContent);
      await bussola.trocarBase('mapa');
      const p = bussola.globo.camadaBase.imageryProvider;
      const bloco = await p.requestImage(5949, 8962, 14, undefined);
      const durante = { base: bussola.globo.chaveBase, modo: p.modo, realceVisivel: bussola.globo.camadaRealce?.show };
      await bussola.trocarBase('satelite');
      return { chaves, barra, durante, bloco: bloco ? [bloco.width, bloco.height] : null,
               realceModo: bussola.globo.camadaRealce?.imageryProvider.modo };
    }""")
    assert not any(c.startswith("orto") for c in r["chaves"]) and "mapa" in r["chaves"]
    assert r["barra"] == ["Satélite", "Mapa"]  # só satélite (Esri, padrão) e mapa (decisão do titular, 1.25.1)
    assert r["durante"]["base"] == "mapa" and r["durante"]["modo"] == "mapa" and not r["durante"]["realceVisivel"], r  # 1.34: abre sem o realce
    assert r["bloco"] == [512, 512] and r["realceModo"] in (None, "sobre")  # 1.34: "Ruas e quadras" só quando escolhido


def test_nome_de_via_legivel(mapa):
    nomes = mapa.evaluate("""async () => { const m = await import('./js/mapavetorial.js');
      return [m.nomeVia('R C 212'), m.nomeVia('AV T 63'), m.nomeVia('Pça Cívica'), m.classeVia(11), m.classeVia(40), m.classeVia(60)]; }""")
    assert nomes == ["R. C-212", "Av. T-63", "Pç. Cívica", "local", "arterial", "expressa"]


def test_lotes_so_do_bairro_escolhido(mapa):
    # Setor Sul: bairro pequeno do centro, carrega rápido.
    r = mapa.evaluate("""async () => {
      const b = bussola.lotes.bairros.find((x) => x.k === 's sul') || bussola.lotes.bairros.find((x) => /sul$/i.test(x.n));
      const ok = await bussola.lotes.adicionar(b.id, { voar: false });
      const it = bussola.lotes.escolhidos.get(b.id);
      const m = await import('./js/lotes.js');
      const foraDoBairro = it.lotes.filter((l) => !m.dentroDe(it.aneis, l.centro[0], l.centro[1])).length;
      const ids = new Set(it.lotes.map((l) => l.centro.join(',')));
      const res = { ok, nome: b.n, n: it.lotes.length, total: it.total, foraDoBairro, unicos: ids.size,
                    camada: !!bussola.lotes.camada, hash: location.hash.includes('l=' + b.id) };
      bussola.lotes.limpar();
      return { ...res, depois: !!bussola.lotes.camada };
    }""")
    assert r["ok"] and r["camada"] and not r["depois"], r
    assert 200 < r["n"] <= r["total"] and r["foraDoBairro"] == 0, r
    assert r["unicos"] >= r["n"] * 0.99, r
    assert r["hash"], r


def test_levantamento_lotes_limites_e_ficha(mapa):
    r = mapa.evaluate("""async () => {
      const lv = bussola.levantamento;
      // Lote só se seleciona com a câmera a 2,5 km ou menos (acima: quadra até 5 km, bairro acima de 5 km).
      bussola.globo.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(-49.2857, -16.7077, 1500) });
      await lv.mostrarBairros(); await lv.detalhes();
      const antes = { lotes: lv.dados.lotes.length, limites: lv.dados.limites.length, camada: !!lv.camadaLotes,
                      bordas: lv.fixos.entities.values.filter((e) => e.show && e.polyline).length };
      const tratou = lv.aoClicar(null, { lon: -49.2857, lat: -16.7077 });
      const titulo = document.querySelector('#ficha-titulo').textContent;
      lv.ocultas.add('Residencial'); lv.redesenhar();
      const semResid = lv._lotesVisiveis().some((l) => l.f === 'Residencial');
      lv.ocultas.delete('Residencial'); lv.opcoes.bairros[1] = false; lv.redesenhar();
      const soJA = lv._lotesVisiveis().every((l) => l.b === 0);
      lv.opcoes.bairros[1] = true; lv.campo.value = 'qd 262b lt 24'; lv._buscar();
      const achou = lv.resultados.textContent;
      lv.campo.value = ''; lv._buscar(); bussola.identificar.fechar();
      // 1.28: a ficha do lote é a mesma de toda Goiânia (fichalote.js) e é montada depois das consultas.
      const fichaPronta = async () => { for (let i = 0; i < 160 && !document.querySelector('#ficha-corpo .pl-rodape'); i++) await new Promise((o) => setTimeout(o, 250)); await new Promise((o) => setTimeout(o, 400)); };
      lv.abrirLote(lv.dados.lotes.find((x) => (lv.empresasDoLote.get(x.i) || []).length)); await fichaPronta();
      const ficha = document.querySelector('#ficha-corpo').textContent;
      // Condomínio: todas as inscrições de IPTU do lote aparecem na ficha, uma embaixo da outra.
      const condo = lv.dados.lotes.find((x) => (lv.unidadesDoLote[x.i] || []).length > 6 && x.f === 'Condomínio residencial');
      lv.abrirLote(condo); await fichaPronta(); [...document.querySelectorAll('#ficha-corpo .pl-acao')].find((b) => /^Mostrar as/.test(b.textContent)).click();
      const unid = { inscricoes: document.querySelectorAll('#ficha-corpo .pl-insc > b').length, titulo: document.querySelector('#ficha-subtitulo').textContent };
      // Edificações 3D dos dois bairros: o mesmo motor das Edificações da cidade, só dentro dos limites.
      lv.opcoes.edificacoes = true; await lv._edificacoes();
      const ed = bussola.edificios;
      unid.edificacoesBairros = { bairros: ed.bairros.size, cidade: ed.cidade, visiveis: ed._visiveis().length, total: ed.lista.length,
        horizontais: ed._visiveis().filter((e) => e.uso === 'horizontal').length };
      lv.opcoes.edificacoes = false; await lv._edificacoes();
      unid.edificacoesDepois = { bairros: ed.bairros.size, primitiva: !!ed.primitiva };
      bussola.identificar.fechar();
      // O tempo do quadro mede só o Conselho Tutelar: as camadas do painel Bairros saem durante a medida.
      const quadro = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
      lv.mostrar = false; lv.redesenhar(); await quadro(); await quadro();
      const b0 = performance.now(); await quadro(); const base = performance.now() - b0;
      lv.opcoes.eleicao = 'ct'; lv.redesenhar(); await lv._rotulando;
      const prov = lv.camadaEleitoral?.imageryProvider;
      const cinza = (prov?.poligonos || []).filter((x) => x.borda === '#ffffff').length;
      const ct = { setas: (prov?.linhas || []).filter((x) => x.tracejado).length,
                   transf: lv.fonte.entities.values.filter((e) => e.levantamento?.dado?.tipo === 'transferido').length,
                   cinza, pontos: lv.fonte.entities.values.filter((e) => e.point).length,
                   comLote: Object.keys(lv.lotesEleitorais || {}).length };
      const t0 = performance.now(); await quadro(); ct.quadroMs = performance.now() - t0 - base; ct.base = base; lv.mostrar = true;
      const alvo = lv._locaisVisiveis.find((x) => x.p.tipo === 'ct');
      const c = alvo.l.centro, ll = [Cesium.Math.toDegrees(c[0] / 6378137), Cesium.Math.toDegrees(2 * Math.atan(Math.exp(c[1] / 6378137)) - Math.PI / 2)];
      ct.clique = lv.aoClicar(null, { lon: ll[0], lat: ll[1] }) && document.querySelector('#ficha-titulo').textContent === alvo.p.nome;
      lv.opcoes.eleicao = ''; lv.opcoes.bocas = true; lv.opcoes.postes = true; lv.redesenhar();
      await lv.postes.mostrar(true, () => true);
      await new Promise((ok) => { const t = setInterval(() => { if (lv.postes.primitiva?.ready) { clearInterval(t); ok(); } }, 200); setTimeout(ok, 60000); });
      const infra = { bocas: lv.fixos.entities.values.filter((e) => e.show && e.levantamento?.tipo === 'boca').length,
                      postes: lv.postes._ids ? lv.postes._ids.size / 2 : 0 };
      // Seleção do poste: sem marcador, haste mais clara; manutenção: o botão liga e desliga o pedido.
      const p0 = lv.postes.dados.postes.find((p) => p.transformador);
      lv.postes.abrir(p0);
      infra.marcadores = bussola.identificar.fonte.entities.values.filter((e) => e.point || e.billboard).length;
      const btn = () => document.querySelector('#ficha-corpo .manut-botao');
      const comLampada = lv.postes.dados.postes.find((p) => p.iluminacao && p.transformador) || p0;
      lv.postes.abrir(comLampada);
      await new Promise((ok) => { const t = setInterval(() => { if (lv.postes.primLampadas?.ready) { clearInterval(t); ok(); } }, 200); setTimeout(ok, 60000); });
      const corLamp = () => { const a = lv.postes.primLampadas.getGeometryInstanceAttributes(lv.postes._lampIds.get(comLampada.i)); return a ? [...a.color].slice(0, 3) : null; };
      infra.partes = ['haste', 'topo', 'trafo', 'braco'].filter((x) => lv.postes._ids.has(`${comLampada.i}:${x}`)).concat(lv.postes._lampIds.has(comLampada.i) ? ['lampada'] : []);
      const m = await import('./js/postes.js');
      infra.altura = m.ALTURA_POSTE;
      infra.escalas = [m.escalaLampada(100), m.escalaLampada(1000), m.escalaLampada(3000), m.escalaLampada(50000)];
      const quad = lv.postes.dados.postes.find((q) => q.material === 'Q' && q !== comLampada), mad = lv.postes.dados.postes.find((q) => q.material === 'M' && q !== comLampada);
      const corDe = (q, parte) => { const a = lv.postes.primitiva.getGeometryInstanceAttributes(lv.postes._ids.get(`${q.i}:${parte}`)); return a ? Cesium.Color.fromBytes(...a.color).toCssHexString() : null; };
      infra.cores = { quadrado: corDe(quad, 'haste'), madeira: corDe(mad, 'haste'), trafo: corDe(lv.postes.dados.postes.find((q) => q.transformador && q !== comLampada), 'trafo') };
      const m0 = await import('./js/postes.js');
      const antesCor = corLamp();
      btn().click(); infra.pedido = btn().getAttribute('aria-pressed'); infra.data = !!document.querySelector('#ficha-corpo .manut input[type=text]');
      const depoisCor = corLamp(); infra.lampadaMudou = !!antesCor && antesCor[0] < depoisCor[0] && antesCor[1] > depoisCor[1];
      infra.corPedido = m0.corLampada(comLampada);
      btn().click(); infra.retirado = btn().getAttribute('aria-pressed');
      infra.historico = document.querySelectorAll('#ficha-corpo .poste-historico input[type=text]').length === lv.postes.historicoDe(p0).length;
      lv.opcoes.bocas = false; lv.opcoes.postes = false; bussola.identificar.fechar(); lv.redesenhar();
      // Grupos de finalidade
      infra.grupos = [...document.querySelectorAll('.mu-ficha')].map((x) => x.dataset.ficha).concat([...document.querySelectorAll('.mu-bloco > span')].map((x) => x.textContent));
      // Escolas e cursos: públicas, particulares por nível e aulas diversas, como marcadores.
      lv.opcoes.escolas = true; lv.redesenhar();
      infra.escolas = lv.escolas.contagem();
      infra.marcEscolas = lv.escolas.fonte.entities.values.length;
      infra.niveis = [...new Set(lv.escolas.itens.flatMap((i) => i.niveis))].sort();
      lv.opcoes.escolas = false; lv.redesenhar();
      infra.textosRemovidos = !/para comparar com o limite|ícone com o número|Bola do topo|Conferência de lotes|Fontes: Mapa Fácil|Camadas → Zonas Eleitorais/.test(document.querySelector('#painel-levantamento').textContent);
      infra.areasSeparadas = !!document.querySelector('#lv-imoveis') && !!document.querySelector('#lv-verdes');
      return { ...antes, tratou, titulo, semResid, soJA, achou, ficha, ct, infra, unid, hash: location.hash.includes('lv=1') };
    }""")
    assert r["lotes"] > 8000 and r["limites"] == 2 and r["camada"] and r["bordas"] >= 2, r
    assert r["tratou"] and r["titulo"].startswith("Quadra "), r
    assert not r["semResid"] and r["soJA"], r
    assert "262B" in r["achou"], r
    for parte in ("Responsável pelo lote", "Empresa", "CNPJ", "Cadastro imobiliário", "Inscrição do lote", "IPTU", "Número predial", "Coordenadas",
                  "Copiar", "Street View", "Editar", "Polígono"):
        assert parte in r["ficha"], (parte, r["ficha"][:300])
    assert "UTM 22S" not in r["ficha"] and "Marcar" not in r["ficha"], r["ficha"][:300]
    u = r["unid"]
    assert u["inscricoes"] > 6 and "Quadra" in u["titulo"] and "lote" in u["titulo"], u
    eb = u["edificacoesBairros"]
    assert eb["bairros"] == 2 and not eb["cidade"] and 500 < eb["visiveis"] < eb["total"] and eb["horizontais"] > 100, eb
    assert u["edificacoesDepois"] == {"bairros": 0, "primitiva": False}, u
    assert r["ct"]["setas"] > 150 and r["ct"]["transf"] > 150 and r["ct"]["cinza"] > 150, r["ct"]
    assert r["ct"]["pontos"] == 0 and r["ct"]["comLote"] > 300 and r["ct"]["clique"], r["ct"]
    # Sem pontos presos ao chão (o que travava). O tempo de quadro do ambiente de teste (sem placa de vídeo)
    # varia demais para servir de critério; fica só um teto contra regressão grave.
    assert r["ct"]["quadroMs"] < 30000, r["ct"]
    assert r["infra"]["bocas"] == 830 and r["infra"]["postes"] > 4600, r["infra"]
    assert r["infra"]["marcadores"] == 0 and r["infra"]["pedido"] == "true" and r["infra"]["data"] and r["infra"]["retirado"] == "false", r["infra"]
    assert r["infra"]["historico"], r["infra"]
    assert r["infra"]["escolas"]["publica"] >= 10 and r["infra"]["escolas"]["particular"] >= 10 and r["infra"]["escolas"]["aulas"] > 100, r["infra"]["escolas"]
    assert r["infra"]["marcEscolas"] > 100 and r["infra"]["niveis"] == ["aulas", "fundamental", "infantil", "medio", "superior"], r["infra"]
    assert r["infra"]["textosRemovidos"] and r["infra"]["areasSeparadas"], r["infra"]
    assert r["infra"]["partes"] == ["haste", "topo", "trafo", "braco", "lampada"] and r["infra"]["lampadaMudou"], r["infra"]
    assert r["infra"]["escalas"] == [1, 1, 4.25, 6], r["infra"]["escalas"]
    assert r["infra"]["corPedido"] == "#ff00ff", r["infra"]
    assert r["infra"]["altura"] == 13.5 and r["infra"]["cores"] == {"quadrado": "#9e9e9e", "madeira": "#8d6e63", "trafo": "#ff0000"}, r["infra"]
    assert r["infra"]["grupos"] == ["Comercial", "Residencial", "Misto", "Público", "Religioso", "Desocupado", "Não identificado",
        "Ruas e avenidas", "Imóveis públicos", "Praças e áreas verdes", "Bocas de lobo", "Postes", "Edificações em 3D", "Escolas e cursos", "Regiões de visita"], r["infra"]["grupos"]  # mural, 1.99
    assert "Pedir manutençãoLT-" in r["ficha"], r["ficha"][:200]
    assert r["hash"], r


# ------------------------------------------------------------------ acesso
def test_edificios_trazem_os_predios_do_iptu(mapa):
    r = mapa.evaluate("""async () => {
      const ed = bussola.edificios;
      await ed.ligar(true);
      const ligada = !!ed.primitiva && ed.cidade;
      const tetos = ed.fonteTetos ? ed.fonteTetos.entities.values.filter((t) => t.polygon?.material).length : 0;
      const k = ed.lista.find((e) => e.n === 'RES KINGDOM PARK'), j = ed.lista.find((e) => e.n === 'JARDA BY PALME');
      ed.selecionar(k.i);
      for (let i = 0; i < 160 && !/Base no 3D/.test(document.querySelector('#ficha-corpo').textContent); i++) await new Promise((o) => setTimeout(o, 250));
      const ficha = document.querySelector('#ficha-corpo').textContent;
      const cor = (e) => ed.corDe(e).toCssHexString();
      const h = ed.lista.find((e) => e.uso === 'horizontal'), c = ed.lista.find((e) => e.uso === 'comercial'), o = { a: 0 };
      const cores = { residencial: cor(k), oficialComAptos: cor({ a: 12 }), horizontal: cor(h), comercial: cor(c), indefinido: cor(o), andarH: h.p, semRotulos: !ed.rotulos };
      bussola.identificar.fechar(); await ed.ligar(false);
      const desligada = !ed.primitiva && !ed.ativo;
      return { ligada, desligada, tetos, total: ed.lista.length, conferidos: ed.conferidos, kingdom: k.p, jarda: j.p, ficha, cores,
               repetidos: ed.lista.filter((e) => !e.lv && e.ci && ed.lista.some((x) => x.lv && x.ci === e.ci)).length };
    }""")
    assert r["ligada"] and r["desligada"], r
    assert r["tetos"] > 500, r  # número do lote e da quadra no teto de cada condomínio/prédio conferido
    assert r["conferidos"] > 600 and r["kingdom"] >= 50 and r["jarda"] >= 23, r
    assert "Inscrições de IPTU no lote" in r["ficha"] and "Base no 3D" in r["ficha"], r["ficha"][:300]
    c = r["cores"]
    assert c["semRotulos"] and c["andarH"] == 1 and r["repetidos"] == 0, r
    assert c["residencial"] == "#2196f3" and c["oficialComAptos"] == "#2196f3" and c["horizontal"] == "#00bfa5" and c["comercial"] == "#e91e63" and c["indefinido"] == "#9e9e9e", c


def test_lote_vira_poligono_editavel(mapa):
    r = mapa.evaluate("""async () => {
      const P = bussola.poligonos, antes = P.lista.length;
      const anel = [[-49.2860, -16.7070], [-49.2855, -16.7070], [-49.2855, -16.7066], [-49.2860, -16.7066]];
      const p = P.doLote({ aneis: [anel], quadra: '200', lote: '7', bairro: 'Jardim América', ci: 'TESTE1', id: 'teste-1' });
      const ficha = document.querySelector('#ficha-corpo').textContent;
      P.editarForma(p);
      const alcas = P.alcas.entities.values.length;
      // inserir um vértice pelo ponto médio e arrastar
      const meio = P.alcas.entities.values.find((e) => e.alca.tipo === 'm' && e.alca.i === 0);
      P.aoPressionar({ id: meio }); P.aoMover({ lon: -49.28575, lat: -16.70710 }); P.aoSoltar();
      const comInserido = p.pontos.length, movido = p.pontos[1];
      // apagar o vértice com o botão direito e desfazer
      const v = P.alcas.entities.values.find((e) => e.alca.tipo === 'v' && e.alca.i === 1);
      P.aoBotaoDireito({ id: v }); const aposApagar = p.pontos.length; P.desfazer(); const aposDesfazer = p.pontos.length;
      P.concluirEdicao();
      // estilo e altitude (volume até o chão)
      p.estilo.preenchimento = '#ff0000'; p.altitude = { modo: 'relativo', altura: 9, estender: true }; P._desenhar(p);
      const kml = P.placemarks([p]);
      const salvo = JSON.parse(localStorage.getItem('bussola:poligonos') || '[]').some((x) => x.id === p.id);
      const repetido = P.doLote({ aneis: [anel], quadra: '200', lote: '7', ci: 'TESTE1', id: 'teste-1' }) === p;
      const medidas = P.medidas(p);
      P.restaurar(p); const restaurado = p.pontos.length;
      P.remover(p);
      return { antes, depois: P.lista.length, ficha, alcas, comInserido, movido, aposApagar, aposDesfazer, kml, salvo, repetido, area: medidas.area, restaurado };
    }""")
    assert "Editar forma" in r["ficha"] and "Altitude" in r["ficha"] and "Estilo" in r["ficha"] and "Medidas" in r["ficha"], r["ficha"][:300]
    assert r["alcas"] == 8 and r["comInserido"] == 5 and abs(r["movido"][1] + 16.7071) < 1e-6, r
    assert r["aposApagar"] == 4 and r["aposDesfazer"] == 5 and r["restaurado"] == 4, r
    assert "<extrude>1</extrude>" in r["kml"] and "relativeToGround" in r["kml"] and "590000ff" in r["kml"].lower(), r["kml"][:400]
    assert r["salvo"] and r["repetido"] and 2000 < r["area"] < 3000 and r["depois"] == r["antes"], r


def test_lotes_aparecem_so_de_perto(mapa):
    r = mapa.evaluate("""async () => {
      const { NIVEIS } = await import('./js/mapavetorial.js');
      return NIVEIS;
    }""")
    assert r["bairros"] < r["quadras"] < r["lotes"] and r["numeroQuadra"] <= r["numeroLote"] and r["lotes"] >= 16, r


def test_sem_login_volta_ao_portal(navegador, servidor):
    ctx = _contexto(navegador, logado=False)
    pagina = ctx.new_page()
    pagina.goto(f"{servidor}/sistema.html#ed=0")
    pagina.wait_for_url("**/index.html?volta=*")
    assert "sistema.html" in pagina.url and pagina.is_visible("#form-acesso")
    ctx.close()


def test_login_errado_e_certo(navegador, servidor):
    ctx = _contexto(navegador, logado=False)
    pagina = ctx.new_page()
    pagina.goto(f"{servidor}/index.html", timeout=90_000)
    pagina.fill("#login", "teste", timeout=90_000)
    pagina.fill("#senha", "senha-errada-000")
    pagina.click("#entrar")
    pagina.wait_for_selector("#mensagem:not([hidden])", timeout=90_000)
    assert "incorretos" in pagina.text_content("#mensagem")
    assert pagina.evaluate("sessionStorage.getItem('bussola:sessao') || localStorage.getItem('bussola:sessao')") is None
    pagina.fill("#login", "  TESTE ")
    pagina.fill("#senha", SENHA_TESTE)
    pagina.check("#lembrar")
    pagina.click("#entrar")
    pagina.wait_for_url("**/sistema.html", wait_until="commit", timeout=120_000)  # só a troca de página
    sessao = json.loads(pagina.evaluate("localStorage.getItem('bussola:sessao')"))
    assert sessao["login"] == "teste" and "resumo" not in sessao and "sal" not in sessao
    ctx.close()


def test_usuario_removido_perde_o_acesso(navegador, servidor):
    """A conferência do acesso não espera a animação de chegada: vale mesmo com o desenho do mapa parado."""
    ctx = navegador.new_context(bypass_csp=True)
    ctx.add_init_script("if (location.pathname.endsWith('sistema.html')) window.requestAnimationFrame = () => 0")
    ctx.route("**/acesso/usuarios.json", lambda r: r.fulfill(status=200, content_type="application/json", body='{"usuarios": []}'))
    ctx.add_init_script("if (location.pathname.endsWith('sistema.html')) "
                        f"localStorage.setItem('bussola:sessao', JSON.stringify({json.dumps(SESSAO_TESTE)}))")
    pagina = ctx.new_page()
    pagina.goto(f"{servidor}/sistema.html#ed=0&r=0", wait_until="commit", timeout=120_000)
    pagina.wait_for_url("**/index.html", wait_until="commit", timeout=180_000)
    assert pagina.evaluate("localStorage.getItem('bussola:sessao')") is None
    ctx.close()


# ------------------------------------------------------- GPS e indicações
def test_gps_mostra_a_posicao(mapa):
    """GPS pelo botão de mira: liga, segue a posição, mostra o cartão; clicar de novo desliga."""
    mapa.evaluate("bussola.identificar.fechar()")
    mapa.click("#nav-local")
    mapa.wait_for_function("bussola.localizacao.posicao !== null", timeout=30_000)
    assert mapa.get_attribute("#nav-local", "aria-pressed") == "true"
    pos = mapa.evaluate("bussola.localizacao.posicao")
    assert abs(pos["lat"] - GPS_JARDIM_AMERICA["latitude"]) < 1e-5
    assert mapa.is_visible("#gps-cartao") and "GPS ativo" in mapa.text_content("#gps-estado")
    assert mapa.evaluate("""() => !document.querySelector('[data-painel=local]') && !document.querySelector('#ind-gps')
      && !document.querySelector('#st-creditos') && !/Dados: Prefeitura/.test(document.querySelector('#rodape, footer, body').innerText)""")
    mapa.click("#nav-local")
    assert mapa.get_attribute("#nav-local", "aria-pressed") == "false" and not mapa.is_visible("#gps-cartao")


def test_sobre_sem_textos_e_sem_botao_link(mapa):
    r = mapa.evaluate("""() => ({ sobre: document.querySelector('[data-secao=sobre]').textContent,
      link: !!document.querySelector('#btn-compartilhar'), validacao: !!document.querySelector('[data-secao=sobre] a[href="validacao.html"]') })""")
    assert "Fontes" not in r["sobre"] and "Projeto independente" not in r["sobre"] and "junta a navegação" not in r["sobre"]
    assert not r["link"] and r["validacao"], r


def test_logs_de_acesso(mapa, servidor):
    r = mapa.evaluate("""async () => {
      const m = await import('./js/registro.js');
      const a = await m.aparelho();
      return { aparelho: a, botao: document.querySelectorAll('[data-secao=sobre] a.botao').length === 1 && !!document.querySelector('[data-secao=sobre] a[href="validacao.html"]') };
    }""")
    assert r["botao"] and r["aparelho"]["tipo"] in ("Computador", "Celular", "Tablet") and r["aparelho"]["navegador"].startswith("Chrome"), r
    ctx = mapa.context
    pagina = ctx.new_page()
    pagina.goto(f"{servidor}/validacao.html")
    pagina.wait_for_selector("#abrir-logs")
    assert not pagina.is_visible("#logs")
    pagina.evaluate("document.querySelector('#abrir-logs').click()")  # a validação ocupa a página ao carregar
    assert pagina.is_visible("#logs") and "Logs de acesso" in pagina.text_content("#logs")  # 1.33.1: a chave dos logs usa a senha única
    pagina.close()


def test_navegacao_fica_no_canto_com_ficha_aberta(mapa):
    antes = mapa.evaluate("document.querySelector('#navegacao').getBoundingClientRect().right")
    mapa.evaluate("bussola.identificar.abrir({ titulo: 'Teste', subtitulo: '', ponto: { lon: -49.28, lat: -16.70, alt: NaN } })")
    r = mapa.evaluate("""() => ({ nav: document.querySelector('#navegacao').getBoundingClientRect().right,
      ficha: document.querySelector('#ficha').getBoundingClientRect(), navLeft: document.querySelector('#navegacao').getBoundingClientRect().left })""")
    mapa.evaluate("bussola.identificar.fechar()")
    assert abs(r["nav"] - antes) < 1, (antes, r)
    assert r["ficha"]["right"] <= r["navLeft"] + 1, r


def test_alturas_de_quadras_e_lotes_e_condominio_horizontal(mapa):
    r = mapa.evaluate("""async () => {
      const m = await import('./js/mapavetorial.js');
      const ver = (h, item, nivel) => { const antes = m.ALTURA.camera; m.ALTURA.camera = h; const v = m.mostraNaAltura(item, nivel); m.ALTURA.camera = antes; return v; };
      const ed = bussola.edificios; await ed.carregar();
      const horiz = ed.lista.filter((e) => e.uso === 'horizontal');
      return {
        faixas: [m.faixaAltura(6000), m.faixaAltura(4500), m.faixaAltura(2800), m.faixaAltura(2300), m.faixaAltura(1500)],
        quadras: [ver(5500, 'quadras', 16), ver(3500, 'quadras', 16)],
        base: [ver(3100, 'lotesBase', 16), ver(3000, 'lotesBase', 16), ver(3100, 'npo', 16), ver(3000, 'npo', 16)],
        numQuadra: [ver(5100, 'numeroQuadra', 16), ver(5000, 'numeroQuadra', 16)],
        numLote: [ver(3000, 'numeroLote', 17), ver(2000, 'numeroLote', 17)],
        horizontais: horiz.length, umPavimento: horiz.every((e) => e.p === 1 && (!e.fx || !e.fx.length) && e.f === e.lote),
      };
    }""")
    assert r["faixas"] == [0, 1, 2, 3, 4]  # 1.90: 5 km e 3 km
    assert r["base"] == [False, True, False, True] and r["quadras"] == [False, True] and r["numQuadra"] == [False, True] and r["numLote"] == [False, True], r
    assert r["horizontais"] > 100 and r["umPavimento"], r


def test_mapa_filtra_bairros_do_painel(mapa):
    r = mapa.evaluate("""async () => {
      const m = await import('./js/mapavetorial.js');
      const lv = bussola.levantamento;
      if (!lv.ativo) await lv.alternar?.(true);
      lv.mostrar = true; lv.opcoes.bairros = [true, false]; lv.redesenhar();
      const comJA = m.FILTRO_BAIRROS.aneis?.length;
      const dentro = m.passaFiltro({ geometry: { rings: [[[-5486600, -1884500], [-5486500, -1884500], [-5486500, -1884400], [-5486600, -1884400]]] } });
      lv.opcoes.bairros = [true, true]; lv.mostrar = false; lv.redesenhar();
      return { comJA, semFiltro: m.FILTRO_BAIRROS.aneis === null, dentro };
    }""")
    assert r["comJA"] == 1 and r["semFiltro"], r


def test_marcadores_de_quadra_e_pracas(mapa):
    # Estado limpo: painel Bairros/Associação fechado (sem filtro de bairros) e Base Cadastral com quadras.
    mapa.evaluate("""async () => { const m = await import('./js/mapavetorial.js');
      const lv = bussola.levantamento; if (lv) { lv.mostrar = false; lv._atualizarFiltroMapa?.(); }
      Object.assign(m.BASE, { ligado: true, quadras: true }); }""")
    mapa.evaluate("bussola.globo.aplicarVisao('-49.2857,-16.7077,1700,0,-90')")
    mapa.wait_for_timeout(1500)
    # A atualização também roda ao parar a câmera; espera a última terminar.
    mapa.evaluate("bussola.quadras.atualizar()")
    mapa.wait_for_function("bussola.quadras.marcadores.length > 20", polling=500, timeout=30_000)
    r = mapa.evaluate("""async () => {
      const m = bussola.quadras.marcadores, nomes = [...bussola.quadras.imagens.keys()].map((k) => k.split('|')[0]);
      const b = m.length ? m.get(0) : null;
      const mv = await import('./js/mapavetorial.js');
      const vista = bussola.globo.camera.computeViewRectangle(bussola.globo.cena.globe.ellipsoid);
      return { n: m.length, pracas: nomes.filter((x) => /^Pça\\./.test(x)).length, sobre: b ? b.disableDepthTestDistance : 0,
        alt: Math.round(mv.ALTURA.camera), h: Math.round(bussola.globo.camera.positionCartographic.height), base: { ...mv.BASE }, filtro: !!mv.FILTRO_BAIRROS.aneis, vista: !!vista }; }""")
    assert r["n"] > 20 and r["pracas"] >= 1 and r["sobre"] > 1e12, json.dumps(r, ensure_ascii=False)  # com o painel Bairros aberto antes, só os bairros marcados



def test_base_cadastral_eleicoes_e_associacao(mapa):
    r = mapa.evaluate("""async () => {
      const m = await import('./js/mapavetorial.js');
      const cam = bussola.camadas, base = cam.grupo('base');
      const antes = m.BASE.ligado;
      cam.ligar('base', false); const desligada = m.BASE.ligado === false; cam.ligar('base', true);
      cam.ligar('eleitoral', true); await new Promise((ok) => setTimeout(ok, 2500));
      const zonas = bussola.camadas.grupo('eleitoral').ligado;
      cam.ligar('conselho', true); await new Promise((ok) => setTimeout(ok, 2500));
      const exclusivo = cam.grupo('eleitoral').ligado && cam.grupo('conselho').ligado; // 1.79: cada botão é independente (os dois podem ficar ligados)
      cam.ligar('eleitoral', false);
      cam.ligar('conselho', false);
      const titulo = document.querySelector('[data-secao=levantamento]').dataset.titulo;
      const camadasTitulo = document.querySelector('[data-secao=camadas]').dataset.titulo;
      return { antes, desligada, base: !base.liga.disabled, zonas, exclusivo, titulo, camadasTitulo };
    }""")
    assert r["desligada"] and r["base"] and r["zonas"] and r["exclusivo"], r
    assert r["titulo"] == "AMC Jardim América" and r["camadasTitulo"] == "Camadas", r


def test_desenho_de_poligono_enorme_e_igual_e_leve(mapa):
    """1.29.0: o traçado só com o que cai no bloco (tracar) desenha o mesmo que o polígono inteiro, com bem menos
    vértices — antes polígonos de dezenas de milhares de vértices (COMURG) travavam as Camadas."""
    r = mapa.evaluate("""async () => {
      const { tracar } = await import('./js/banco-desenho.js');
      let semente = 7; const R = () => { semente = (semente * 16807) % 2147483647; return semente / 2147483647; };
      let pior = 0, antes = 0, depois = 0;
      for (let t = 0; t < 12; t++) {
        const n = 4000, xy = new Float64Array(n * 2); let ang = 0;
        const cx = R() * 1000 - 300, cy = R() * 1000 - 300, raio = 300 + R() * 3000;
        for (let i = 0; i < n; i++) { ang += Math.PI * 2 / n; const r = raio * (0.5 + R() * 0.5); xy[i * 2] = cx + Math.cos(ang) * r; xy[i * 2 + 1] = cy + Math.sin(ang) * r; }
        const des = (novo) => { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
          let k = 0; const conta = { moveTo: (x, y) => { k++; g.moveTo(x, y); }, lineTo: (x, y) => { k++; g.lineTo(x, y); } };
          g.beginPath();
          if (novo) tracar(conta, xy, 0, n, (v) => v, (v) => v, 256);
          else for (let a = 0; a < n; a++) a ? conta.lineTo(xy[a * 2], xy[a * 2 + 1]) : conta.moveTo(xy[0], xy[1]);
          g.closePath(); g.fillStyle = '#f00'; g.fill('evenodd'); return [g.getImageData(0, 0, 256, 256).data, k]; };
        const [a, ka] = des(false), [b, kb] = des(true); antes += ka; depois += kb;
        let d = 0; for (let i = 3; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) > 60) d++;
        pior = Math.max(pior, d);
      }
      return { pior, antes, depois };
    }""")
    assert r["pior"] < 400, r            # só a borda suavizada muda (até ~0,6% do bloco, conforme o navegador)
    assert r["depois"] < r["antes"] * 0.6, r


def test_eleicao_desligada_nao_deixa_camada_e_zonas_do_banco(mapa):
    r = mapa.evaluate("""async () => {
      const cam = bussola.camadas, n0 = bussola.globo.viewer.imageryLayers.length;
      const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
      cam.ligar('eleicoes', true); // 1.79: o título Eleições é portão
      cam.ligar('eleitoral', true);
      for (let i = 0; i < 60 && !bussola.eleicoes.areas.length; i++) await espera(500);
      const zonas = bussola.eleicoes.areas.length;
      cam.ligar('eleitoral', false); await espera(1500);
      cam.ligar('conselho', true); await espera(3000); cam.ligar('conselho', false); await espera(1500);
      cam.ligar('eleicoes', false);
      return { zonas, n0, depois: bussola.globo.viewer.imageryLayers.length };
    }""")
    assert r["zonas"] >= 9 and r["depois"] == r["n0"], r


def test_busca_de_lote_exata_no_levantamento(mapa):
    r = mapa.evaluate("""async () => {
      const lv = bussola.levantamento; await lv.carregar?.(); await lv.detalhes();
      const achar = async (q) => { lv.campo.value = q; lv._buscar(); return [...document.querySelectorAll('.lv-resultados li small')].map((s) => s.textContent); };
      const r = { lt24: await achar('qd 262b lt 24'), lt7: await achar('quadra 262b lote 7') };
      lv.campo.value = ''; lv._buscar();
      return r;
    }""")
    assert r["lt24"] and all("Qd 262B Lt 24" in t for t in r["lt24"]), r
    assert r["lt7"] and all("Lt 6-8" in t for t in r["lt7"]), r


def test_dados_complementares_no_sobre_e_na_ficha(mapa):
    r = mapa.evaluate("""async () => {
      bussola.abrirPainel('sobre');
      const caixa = document.querySelector('#cofre-sobre');
      const temCampo = !caixa.querySelector('input[type=password]') && !document.querySelector('input[type=password]'); // a senha fica na página de validação
      const msg = caixa.textContent;
      await bussola.identificar.emPonto({ lon: -49.2600, lat: -16.6800, alt: NaN });
      await new Promise((ok) => setTimeout(ok, 6000));
      const corpo = document.querySelector('#ficha-corpo').textContent;
      return { temCampo, msg, semBotao: !/Ver cadastro imobili/.test(corpo), cadastro: /Cadastro imobiliário/.test(corpo),
               inscricoes: /Inscrição do lote/.test(corpo), semAviso: /Responsável pelo lote/.test(corpo) && !/🔒|senha|[Ll]ibere/.test(corpo) };
    }""")
    assert r["temCampo"] and "🔒" in r["msg"], r  # 1.33: o Sobre só mostra o estado, sem explicar a senha
    assert r["semBotao"] and r["cadastro"] and r["inscricoes"] and r["semAviso"], r  # 1.98: sem a senha, só fica sem a informação


def test_busca_de_pessoas_so_com_dados_liberados(mapa):
    r = mapa.evaluate("""async () => {
      const b = await import('./js/banco.js');
      const fechado = await b.buscarPessoas('SILVA');
      const campo = document.querySelector('#busca');
      campo.value = 'Maria da Silva'; campo.dispatchEvent(new Event('input'));
      await new Promise((ok) => setTimeout(ok, 800));
      const semGrupo = !/Pessoas \\(dados complementares\\)/.test(document.querySelector('#busca-resultados, #resultados-busca, [role=listbox]')?.textContent || '');
      campo.value = ''; campo.dispatchEvent(new Event('input'));
      bussola.identificar.abrir({ titulo: 'Teste', subtitulo: '' });
      bussola.identificar.piscar([[[-49.286, -16.708], [-49.285, -16.708], [-49.285, -16.707], [-49.286, -16.707]]]);
      const piscando = bussola.identificar.fonte.entities.values.length >= 2;
      bussola.identificar.fechar();
      return { fechado: fechado.length, semGrupo, piscando, limpou: bussola.identificar.fonte.entities.values.length === 0 };
    }""")
    assert r["fechado"] == 0 and r["semGrupo"] and r["piscando"] and r["limpou"], r



def test_senha_do_cofre_na_validacao_e_sem_mapa_facil(navegador, servidor):
    ctx = _contexto(navegador)
    externos = []
    ctx.on("request", lambda r: "portalmapa" in r.url and externos.append(r.url))
    p = ctx.new_page()
    p.goto(f"{servidor}/validacao.html")
    # 1.33: um campo só, no fim da página, com o título "#" e nenhuma indicação do que a senha faz
    p.wait_for_selector("#senha-corpo input[type=password]", timeout=60_000)
    tem = p.evaluate("document.querySelector('#senha-titulo').textContent === '#' && !document.querySelector('#senha-corpo input').placeholder")
    # Só o HTML: o evento "load" do mapa pode passar de 30 s no ambiente de teste (o sistema fica pronto depois).
    p.goto(f"{servidor}/sistema.html#ed=0&r=0", wait_until="domcontentloaded", timeout=120_000)
    p.wait_for_function("window.bussola && bussola.pronto", timeout=180_000)
    p.evaluate("for (const g of bussola.camadas.grupos) if (!g.consulta && !g.proprio) bussola.camadas.ligar(g.chave, true)")
    p.wait_for_timeout(6000)
    busca = p.evaluate("document.querySelector('#busca').value")
    ctx.close()
    assert tem and busca == "" and not externos, (tem, busca, externos[:3])


def test_base_cadastral_opcoes_sem_repeticao_e_funcionando(mapa):
    """1.25.1: sem opções repetidas nem as retiradas (Setor Cadastral, Logradouro, Logradouro por Bairro); áreas
    públicas divididas em áreas verdes/praças e imóveis públicos; cada resultado vem da camada certa."""
    r = mapa.evaluate("""async () => {
      const m = await import('./js/mapavetorial.js');
      const base = bussola.camadas.grupo('base');
      if (!base.corpo.dataset.pronto) { bussola.camadas._montarCorpo(base, base.corpo); base.corpo.dataset.pronto = '1'; }
      const texto = base.corpo.textContent;
      const repetidos = ['Divisas de Lote', 'Divisas de Quadra', 'Divisas de Bairro', 'Área Pública', 'Segmento de Logradouro',
        'Setor Cadastral', 'Logradouro por Bairro'].filter((t) => texto.includes(t));
      const cad = bussola.camadas.grupo('edificacoes'); if (!cad.corpo.dataset.pronto) { bussola.camadas._montarCorpo(cad, cad.corpo); cad.corpo.dataset.pronto = '1'; }
      const novos = ['Número Predial Oficial'].filter((t) => texto.includes(t)).concat(['Praças, parques e áreas verdes', 'Municipal', 'Estadual', 'Federal'].filter((t) => cad.corpo.textContent.includes(t) && !texto.includes(t)));
      const semCadastro = !texto.includes('Cadastro Imobiliário (na ficha do lote)'); // 1.34: opção retirada
      const antes = { ...m.BASE };
      Object.assign(m.BASE, { ligado: true, cadastroLigado: true, npo: true, areasVerdes: true, imoveisPublicos: true, atividades: true });
      const alturaAntes = m.ALTURA.camera; m.ALTURA.camera = 1500; // atividades: só abaixo de 5 km
      const ids = bussola.camadas.consultaBase().ids;
      const prov = new m.ProvedorVetorial({ modo: 'mapa', retangulo: bussola.globo.ret });
      const g = new Cesium.WebMercatorTilingScheme();
      const d = await prov._dados(g.tileXYToNativeRectangle(47595, 71698, 17), 17, () => false);
      Object.assign(m.BASE, antes); m.ALTURA.camera = alturaAntes;
      const tipo = (lista, t) => lista.length > 0 && lista.every((f) => t === 'ponto' ? f.geometry?.x != null : !!f.geometry?.rings);
      return { repetidos, novos, ids, npo: tipo(d.npo, 'area') && d.npo.every((f) => 'nm_npo' in f.attributes),
        atv: tipo(d.atividades, 'ponto') };
    }""")
    assert not r["repetidos"] and len(r["novos"]) == 5, r
    assert r["ids"] == [0, 1, 2, 4, 5, 9], r
    assert r["npo"] and r["atv"], r


def test_canteiros_centrais_e_nomes_completos(mapa):
    """Canteiros centrais estimados (areas_complemento.json) aparecem como áreas verdes, com ficha; nomes completos do Google."""
    r = mapa.evaluate("""async () => {
      const lv = bussola.levantamento;
      await lv.mostrarBairros(); await lv.detalhes();
      const cant = lv.dados.areas.filter((a) => a.estimado);
      const imig = lv.dados.areas.find((a) => a.nome === 'Praça C232 - Praça do Imigrante Italiano');
      lv.opcoes.verdes = true; lv.redesenhar();
      const desenhados = lv.fixos.entities.values.filter((e) => e.show && e.levantamento?.dado?.estimado).length;
      const t63 = cant.find((a) => a.nome === 'Canteiro Central - Av. T63 - Jardim América');
      lv.abrirArea(t63);
      const ficha = { titulo: document.querySelector('#ficha-titulo').textContent, corpo: document.querySelector('#ficha-corpo').textContent };
      lv.abrirArea(imig);
      const fichaImig = document.querySelector('#ficha-corpo').textContent;
      lv.opcoes.verdes = false; lv.redesenhar(); bussola.identificar.fechar();
      return { n: cant.length, aneis: cant.every((a) => a.aneis.length === a.g.length), desenhados, ficha,
               imig: imig && imig.tambem, fichaImig, semDuplicar: lv.dados.areas.filter((a) => a.nome === 'Praça C232').length };
    }""")
    assert r["n"] >= 10 and r["aneis"] and r["desenhados"] >= r["n"], r
    assert r["ficha"]["titulo"] == "Canteiro Central - Av. T63 - Jardim América", r["ficha"]
    assert "AP-JA-CC" in r["ficha"]["corpo"] and "estimado" in r["ficha"]["corpo"], r["ficha"]
    assert r["imig"] == "Praça C232" and "Praça do Imigrante Italiano" in r["fichaImig"] and r["semDuplicar"] == 0, r


def test_conselho_tutelar_regioes_oficiais(mapa):
    """Regiões do Conselho Tutelar pela Resolução CMDCA 85/2023 (duas Regiões da SEPLAM cada), com bairros e locais na ficha."""
    r = mapa.evaluate("""async () => {
      const e = bussola.eleicoes;
      await e.definir('conselho');
      const nomes = e.areas.map((a) => a.props.regiao).sort();
      const tratou = e.aoClicar({ lon: -49.2857, lat: -16.7077 });   // Jardim América
      const ficha = { titulo: document.querySelector('#ficha-titulo').textContent, corpo: document.querySelector('#ficha-corpo').textContent };
      const campinas = e.aoClicar({ lon: -49.2950, lat: -16.6740 }) && document.querySelector('#ficha-titulo').textContent;
      const tracejadas = e.fonte.entities.values.filter((x) => x.polyline && x.polyline.material instanceof Cesium.PolylineDashMaterialProperty).length;
      await e.definir(''); bussola.identificar.fechar();
      return { nomes, tratou, ficha, campinas, tracejadas, sub: (e._subregioes || []).length };
    }""")
    assert r["nomes"] == ["Campinas", "Centro-Sul", "Leste", "Noroeste", "Norte", "Oeste"], r
    assert r["tratou"] and r["ficha"]["titulo"] == "Conselho Tutelar Centro-Sul", r["ficha"]
    assert "Central + Sul" in r["ficha"]["corpo"] and "Região Sul" in r["ficha"]["corpo"] and "Resolução CMDCA n.º 85/2023" in r["ficha"]["corpo"], r["ficha"]
    assert "Jardim América" in r["ficha"]["corpo"] and "COLÉGIO ESTADUAL JARDIM AMÉRICA" in r["ficha"]["corpo"].upper(), r["ficha"]["corpo"][:400]
    # As 12 Regiões ficam só na ficha: nenhuma divisa (linha branca) dentro dos Conselhos.
    assert r["campinas"] == "Conselho Tutelar Campinas" and r["sub"] == 12 and r["tracejadas"] == 0, r


def test_mapa_abre_com_a_trava_de_seguranca(navegador, servidor):
    """Com a política de segurança (CSP) LIGADA, como no navegador de quem usa: o globo carrega e desenha,
    sem nenhuma violação da CSP nem erro de página (os demais testes rodam com a CSP desligada)."""
    import time as _t
    ctx = navegador.new_context(viewport={"width": 1280, "height": 800})
    ctx.route("**/acesso/usuarios.json", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps(USUARIOS_TESTE)))
    ctx.route("https://script.google.com/**", lambda r: r.abort())  # os testes nunca escrevem na planilha da Associação
    ctx.add_init_script(f"localStorage.setItem('bussola:sessao', JSON.stringify({json.dumps(SESSAO_TESTE)}))")
    ctx.add_init_script("window.__csp = []; document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI + ' ' + (e.sourceFile || '').split('/').pop() + ':' + e.lineNumber + ':' + e.columnNumber));")
    p = ctx.new_page()
    erros = []
    p.on("pageerror", lambda e: erros.append(str(e)[:200]))
    p.goto(f"{servidor}/sistema.html#ed=0&r=0&b=mapa", wait_until="domcontentloaded", timeout=120_000)
    for _ in range(90):  # sem wait_for_function: ele usa eval, que a CSP bloqueia
        if p.evaluate("!!(window.bussola && bussola.pronto)"):
            break
        _t.sleep(2)
    carregou = False
    for _ in range(90):
        if p.evaluate("bussola.globo.cena.globe.tilesLoaded"):
            carregou = True
            break
        _t.sleep(2)
    r = p.evaluate("({ csp: window.__csp, erros: bussola.erros, camadas: bussola.globo.viewer.imageryLayers.length })")
    ctx.close()
    assert carregou, "o globo não terminou de carregar com a CSP ligada"
    # Única exceção conhecida: a biblioteca protobuf, dentro do Cesium, testa um eval num try/catch e segue sem ele.
    csp = [v for v in r["csp"] if not v.startswith("script-src eval Cesium.js")]
    assert not csp and not erros and not r["erros"], (r, erros)


def test_versao_1_25_1_fundos_base_cadastral_e_divisas(mapa):
    r = mapa.evaluate("""async () => {
      const m = await import('./js/mapavetorial.js');
      const base = bussola.camadas.grupo('base');
      if (!base.corpo.dataset.pronto) { bussola.camadas._montarCorpo(base, base.corpo); base.corpo.dataset.pronto = '1'; }
      const t = base.corpo.textContent;
      const painel = document.querySelector('[data-secao=imagens]').textContent;
      return { bases: bussola.globo.basesDisponiveis().filter((b) => b.tipo !== 'historico').map((b) => b.chave),
        verdes: (() => { const c = bussola.camadas.grupo('edificacoes'); if (!c.corpo.dataset.pronto) { bussola.camadas._montarCorpo(c, c.corpo); c.corpo.dataset.pronto = '1'; } return c.corpo.textContent.includes('Praças, parques e áreas verdes'); })(),
        imoveis: bussola.camadas.grupo('edificacoes').corpo.textContent.includes('Imóveis Públicos'),
        retirados: ['Setor Cadastral', 'Logradouro por Bairro', 'Áreas públicas (verde)'].filter((x) => t.includes(x)),
        textos: ['ortofoto da Prefeitura', 'Arraste a barra vertical', 'municípios limítrofes aparecem só'].filter((x) => painel.includes(x)) };
    }""")
    assert r["bases"] == ["satelite", "mapa"], r
    assert r["verdes"] and r["imoveis"] and not r["retirados"] and not r["textos"], r


def test_conselho_divisa_norte_leste_pela_br153():
    import json as _j
    from shapely.geometry import shape
    from shapely.ops import unary_union
    raiz = DOCS.parent
    d = _j.loads((DOCS / "data" / "conselho_regioes.geojson").read_text(encoding="utf-8"))
    cs = {f["properties"]["regiao"]: shape(f["geometry"]) for f in d["features"] if f["properties"].get("tipo", "conselho") == "conselho"}
    refs = _j.loads((raiz / "scripts" / "dados" / "referencias_conselho.geojson").read_text(encoding="utf-8"))
    br = unary_union([shape(f["geometry"]) for f in refs["features"] if "BR 153" in str(f["properties"].get("nome"))])
    divisa = cs["Norte"].boundary.intersection(cs["Leste"].boundary.buffer(1e-5))
    assert divisa.length > 0 and divisa.intersection(br.buffer(0.0003)).length / divisa.length > 0.95


def test_transito_no_painel_camadas(mapa):
    """1.37: Vias e Mobilidade — avenidas, transporte coletivo, vias sem asfalto, propostas e o Trânsito em 3 subdivisões."""
    r = mapa.evaluate("""async () => {
      const cam = bussola.camadas; const g = cam.grupo('viario');
      if (!g.corpo.dataset.pronto) { await cam._montarCorpo(g, g.corpo); g.corpo.dataset.pronto = '1'; }
      // 1.65: nada vem marcado; marca o grupo da Sinalização Semafórica pelo interruptor do título
      cam.ligar('viario', true);
      [...g.corpo.querySelectorAll('.linha-chave:not(.dren-sub-linha)')].find((x) => x.textContent.startsWith('Sinalização Semafórica')).querySelector('input').click();
      // 1.79: o título do grupo é portão; o item é marcado à parte
      [...g.corpo.querySelectorAll('.dren-sub-linha')].find((x) => x.textContent.startsWith('Cruzamentos semaforizados')).querySelector('input').click();
      for (let i = 0; i < 80 && !(window.BussolaTransito?.ligada('semaforos')); i++) await new Promise((o) => setTimeout(o, 250));
      const T = window.BussolaTransito;
      const r = { titulo: g.titulo, transito: !!cam.grupos.find((x) => x.chave === 'transito'), subt: [...g.corpo.querySelectorAll('.linha-chave:not(.dren-sub-linha) > span:first-child')].map((x) => x.textContent).filter((t) => /^Sinaliza|^Fiscaliza/.test(t)),
        notas: g.corpo.querySelectorAll('.nota').length, semaforos: T.ligada('semaforos'), noticias: g.corpo.textContent.includes('Notícias') };
      cam.ligar('viario', false);
      for (let i = 0; i < 40 && T.ligada('semaforos'); i++) await new Promise((o) => setTimeout(o, 250));
      r.desligado = !T.ligada('semaforos');
      return r;
    }""")
    assert r["titulo"] == "Vias e Mobilidade" and not r["transito"] and not r["notas"] and not r["noticias"], r
    assert r["subt"] == ["Sinalização Semafórica", "Fiscalização Eletrônica", "Sinalização Horizontal e Dispositivos"], r
    assert r["semaforos"] and r["desligado"], r


def test_cadastro_do_lote_entra_no_banco(mapa):
    """1.102: o cadastro sai cifrado, passa pelo Drive, entra no banco e volta noutro aparelho; sem resposta, fica no aparelho e vai depois."""
    r = mapa.evaluate("""async () => {
      const { CadastroAssociacao } = await import('./js/cadastrolote.js'), { quadroDoLote } = await import('./js/painellote.js'), { CFG } = await import('./js/config.js');
      const limpa = () => { for (const k of Object.keys(localStorage)) if (/^bussola:cadastro-(lotes|drive):teste$/.test(k)) localStorage.removeItem(k); }; limpa();
      const antes = [CFG.cadastroAssociacao, window.fetch, window.bussolaSessao], enviados = [], pedidos = []; let falha = false, fila = {}, banco = null, chave = '', antigos = { 'X|1|1': { uso: 'vago', em: '2026-12-31T00:00:00.000Z' } };
      const K = btoa('k'.repeat(32)).replace(/=+$/, '');
      const passar = () => { banco = { chave_cofre: chave, lotes: { ...banco?.lotes, ...fila } }; fila = {}; antigos = {}; }; // o que receber_cadastros.py e a limpeza do Drive fazem
      CFG.cadastroAssociacao = { url: '' }; const semDrive = new CadastroAssociacao('teste').situacaoDrive;
      CFG.cadastroAssociacao = { url: 'https://drive.teste/exec' }; window.bussolaSessao = { ...antes[2], chaveCadastro: 'a'.repeat(64) };
      window.fetch = async (u, o) => {
        if (String(u).startsWith('data/bairros/cadastros/')) return new Response(JSON.stringify(u.endsWith('indice.json') ? { contas: banco ? ['teste'] : [] } : banco));
        if (u !== 'https://drive.teste/exec') return antes[1](u, o);
        const p = JSON.parse(o.body); pedidos.push(p.acao); enviados.push(o.body); await new Promise((ok) => setTimeout(ok, 20));
        if (falha) return new Response('{"erro":"fora do ar"}');
        if (p.acao === 'ler') return new Response(JSON.stringify({ ok: true, chave: K, fila, antigos }));
        chave ||= p.chave_cofre || ''; const recusados = {}; for (const { lote, em, c } of p.itens) if (lote === 'X|9|9') recusados[lote] = 'grande demais'; else fila[lote] = { em, c };
        return new Response(JSON.stringify({ ok: true, recusados, mais_novos: {} })); };
      try {
        const c = new CadastroAssociacao('teste'); // já começa lendo
        await c.salvar('X|1|2', { uso: 'comercial', org: 'individual', ocupantes: [{ tipo: 'comercial', nome: 'Fulana Açaí', assoc: true }] });
        const durante = !!fila['X|1|2'] && !!fila['X|1|1'], aberto = enviados.some((t) => /Fulana|comercial/.test(t)), caminho = c.situacaoDe('X|1|2');
        falha = true; await c.salvar('X|1|3', { uso: 'vago' }); const erro = c.situacaoDrive, local = !!c.de('X|1|3'), temporizador = !!c._denovo && c._espera === 60000;
        falha = false; dispatchEvent(new Event('online')); await c._indoDrive; const reenviou = !!fila['X|1|3'] && temporizador && !c._espera;
        passar(); const n = pedidos.length; await c.sincronizarDrive(); const semRepetir = pedidos.length - n, comChave = chave.length > 100; const nota = quadroDoLote({ cadastro: c, chave: 'X|1|2', extra: {} }).querySelector('.cl-rodape').textContent, soBanco = !Object.keys(fila).length;
        await c.salvar('X|9|9', { uso: 'vago' }); await c.salvar('X|1|4', { uso: 'vago' }); const recusa = c.situacaoDrive, seguiu = !!fila['X|1|4']; clearTimeout(c._denovo);
        limpa(); const outro = new CadastroAssociacao('teste'); await outro.sincronizarDrive(); clearTimeout(outro._denovo);
        return { semDrive, durante, aberto, caminho, erro, local, reenviou, semRepetir, comChave, nota, soBanco, recusa, seguiu, outro: Object.keys(outro.lotes).sort(), volta: outro.de('X|1|2')?.ocupantes };
      } finally { [CFG.cadastroAssociacao, window.fetch, window.bussolaSessao] = antes; limpa(); }
    }""")
    assert "neste aparelho" in r["semDrive"] and r["durante"] and not r["aberto"] and "alguns minutos" in r["caminho"], r
    assert "fora do ar" in r["erro"] and r["local"] and r["reenviou"] and r["semRepetir"] == 1, r
    assert "Guardado no banco da Bússola" in r["nota"] and r["soBanco"] and r["comChave"], r
    assert r["outro"] == ["X|1|1", "X|1|2", "X|1|3", "X|1|4"] and r["volta"] == [{"tipo": "comercial", "nome": "Fulana Açaí", "assoc": True}], r
    assert "9/9 (grande demais)" in r["recusa"] and r["seguiu"], r


def test_filtros_corrigidos_na_1_91_1(mapa):
    """1.91.1: Risco Geológico liga o desenho; Subzona Fiscal tem a área de cada registro; milhares de ícones usam a mesma imagem."""
    r = mapa.evaluate("""async () => {
      const C = bussola.camadas; await C.montarTodos?.(); const G = C.grupo('meio'), cx = G.corpo.querySelector('input[data-tema="Mapa_MeioAmbiente"][data-id="14"]');
      cx.click(); await new Promise((ok) => setTimeout(ok, 400)); const liga = C.geo360.externo.risco; cx.click(); C.ligar('meio', false);
      await new Promise((ok) => setTimeout(ok, 400)); const desliga = C.geo360.externo.risco;
      const { consultarOuServidor } = await import('./js/banco.js');
      const f = (await consultarOuServidor('Mapa_Fiscalizacao', 0, { f: 'json', where: '1=1', outFields: '*', returnGeometry: 'true', outSR: '4326' })).features;
      const { imagemUnica } = await import('./js/util.js'), c = document.createElement('canvas'), a = imagemUnica(c);
      return { liga, desliga, n: f.length, comArea: f.filter((x) => x.geometry?.rings?.length).length, igual: a === imagemUnica(c) && a.startsWith('data:image/png') };
    }""")
    assert r == {"liga": True, "desliga": False, "n": 1209, "comArea": 1209, "igual": True}, r


def test_mapa_parado_descansa_e_filtro_le_so_a_tela(navegador, servidor):
    """1.91.2: sem nada marcado o mapa para de desenhar; um filtro de lotes lê a área da tela, não a cidade inteira."""
    ctx = _contexto(navegador)
    p = ctx.new_page()
    p.set_default_timeout(180_000)
    lidos = []
    p.on("request", lambda r: "/banco/" in r.url and lidos.append(r.url))
    p.goto(f"{servidor}/sistema.html#ed=0&r=0")
    p.wait_for_function("window.bussola && bussola.pronto")
    p.evaluate("""() => { bussola.globo.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(-49.2817, -16.7047, 900) });
      window.__q = 0; bussola.globo.cena.postRender.addEventListener(() => { window.__q++; }); }""")
    # até 60 s para terminar de carregar; depois, 3 s seguidos sem nenhum quadro novo
    quadros = p.evaluate("""async () => { let n = -1; for (let i = 0; i < 20 && n; i++) {
      const a = window.__q; await new Promise((ok) => setTimeout(ok, 3000)); n = window.__q - a; } return n; }""")
    assert quadros == 0, quadros
    lidos.clear()
    p.evaluate("""async () => { const C = bussola.camadas; await C.montarTodos?.();
      [...document.querySelectorAll('#lista-camadas label')].find((l) => l.textContent.trim() === 'Condomínios').querySelector('input').click(); }""")
    p.wait_for_timeout(3000)
    p.wait_for_function("bussola.globo.cena.globe.tilesLoaded", polling=1000)
    n = len(lidos)
    # inclinado, o fundo do mapa usa blocos grandes: nenhum deles pode ficar vazio na tela
    p.evaluate("""() => bussola.globo.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(-49.2817, -16.7274, 2800),
      orientation: { heading: 0, pitch: Cesium.Math.toRadians(-25), roll: 0 } })""")
    p.wait_for_timeout(1500)
    vazios = None
    for _ in range(110):
        vazios = p.evaluate("""() => { const g = bussola.globo.cena.globe; if (!g.tilesLoaded) return null; let usados = 0, vazios = 0;
          for (const t of g._surface._tilesToRender) for (const { readyImagery: m } of t.data.imagery) { const q = m?.imageryLayer.imageryProvider; const s = q?._passagem; if (!s) continue;
            const k = `${m.level}/${m.x}/${m.y}`; if (s.vazios.has(k)) vazios++; else if (s.usados.has(k)) usados++; }
          return { usados, vazios }; }""")
        if vazios and vazios["usados"] and not vazios["vazios"]:
            break
        p.wait_for_timeout(2000)
    ctx.close()
    assert 0 < n < 600, n  # na 1.91.1 eram mais de 1.100
    assert vazios and vazios["usados"] and not vazios["vazios"], vazios


def test_guarda_codigo_e_dados_por_versao(navegador, servidor):
    """1.93.0: código e dados guardados no aparelho valem só para a versão publicada; versão nova apaga tudo ao abrir."""
    ctx = _contexto(navegador, logado=False)
    p = ctx.new_page()
    p.goto(f"{servidor}/index.html")
    p.evaluate("() => navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => true)")
    p.wait_for_function("navigator.serviceWorker.controller")
    p.goto(f"{servidor}/index.html")
    estado = """async () => { const c = await caches.open('bussola-codigo');
      await (await fetch('data/lugares.json')).text(); await (await fetch('data/associacoes.json')).text();
      await new Promise((ok) => setTimeout(ok, 500));
      return { versao: await (await c.match('versao-guardada'))?.text(), chaves: (await c.keys()).map((r) => new URL(r.url).pathname) }; }"""
    a = p.evaluate(estado)
    atual = p.evaluate("async () => (await (await fetch('js/config.js?nc=1')).text()).match(/VERSAO = '([^']+)'/)[1]")
    assert a["versao"] == atual and "/data/lugares.json" in a["chaves"] and "/data/associacoes.json" not in a["chaves"], a
    p.evaluate("""async () => { const c = await caches.open('bussola-codigo'); await c.put('versao-guardada', new Response('0.0.1'));
      await c.put('data/so-da-versao-antiga.json', new Response('1')); }""")
    p.goto(f"{servidor}/index.html")
    b = p.evaluate(estado)
    ctx.close()
    assert b["versao"] == atual and "/data/so-da-versao-antiga.json" not in b["chaves"], b


def test_filtro_pesado_le_so_o_que_aparece(navegador, servidor):
    """1.94.0: Unidade Territorial não lê a cidade inteira; Curva de Nível (um arquivo só) é baixada uma vez."""
    ctx = _contexto(navegador)
    p = ctx.new_page()
    p.set_default_timeout(180_000)
    lidos = []
    ctx.on("request", lambda r: "/banco/" in r.url and lidos.append(r.url.split("?")[0]))
    p.goto(f"{servidor}/sistema.html#ed=0&r=0")
    p.wait_for_function("window.bussola && bussola.pronto")
    p.evaluate("bussola.globo.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(-49.2817, -16.7047, 900) })")
    for nome in ("Unidade Territorial", "Curva de Nível (5 m)"):
        p.evaluate("""async (nome) => { await bussola.camadas.montarTodos?.();
          [...document.querySelectorAll('#lista-camadas label')].find((l) => l.textContent.trim() === nome).querySelector('input').click(); }""", nome)
        p.wait_for_timeout(3000)
        p.wait_for_function("bussola.globo.cena.globe.tilesLoaded", polling=1000)
    for _ in range(60):  # máquina lenta: o globo pode se dizer pronto antes de pedir o arquivo
        if any("/Mapa_MeioAmbiente/7/todos" in u for u in lidos): break
        p.wait_for_timeout(1000)
    p.wait_for_timeout(2000)
    ctx.close()
    longe = {u for u in lidos if "/Mapa_Tributario_Web/0/v12/" in u}
    curvas = [u for u in lidos if "/Mapa_MeioAmbiente/7/todos" in u]
    assert 0 < len(longe) < 30, len(longe)  # na 1.93.0 eram os 39 da cidade
    assert len(curvas) == 1, curvas


def test_vizinhanca_lida_com_o_mapa_parado(navegador, servidor):
    """1.97.0: com o mapa parado, os dados em volta da tela são lidos antes, sem desenhar; ao mover, para de pedir."""
    ctx = _contexto(navegador)
    p = ctx.new_page()
    p.set_default_timeout(180_000)
    p.goto(f"{servidor}/sistema.html#ed=0&r=0")
    p.wait_for_function("window.bussola && bussola.pronto")
    p.evaluate("bussola.globo.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(-49.2817, -16.7047, 900) })")
    p.evaluate("""async () => { const v = bussola.globo.vizinhanca, ler = v._emVolta.bind(v); window.__lidos = [];
      v._emVolta = () => ler().map((b) => ({ ...b, provedor: { antecipar: async (...a) => { await b.provedor.antecipar(...a); __lidos.push(b.nivel + '/' + b.x + '/' + b.y); } } }));
      await bussola.camadas.montarTodos?.();
      [...document.querySelectorAll('#lista-camadas label')].find((l) => l.textContent.trim() === 'Unidade Territorial').querySelector('input').click(); }""")
    p.wait_for_function("__lidos.length >= 8", polling=500)
    r = p.evaluate("""() => { const v = bussola.globo.vizinhanca, naTela = new Set();
      for (const b of bussola.globo.cena.globe._surface._tilesToRender) for (const { readyImagery: m } of b.data.imagery) if (m?.imageryLayer.imageryProvider.antecipar) naTela.add(m.level + '/' + m.x + '/' + m.y);
      const vez = v.vez; bussola.globo.camera.moveStart.raiseEvent();
      return { repetidos: __lidos.filter((k) => naTela.has(k)).length, parou: v.vez !== vez && v.movendo }; }""")
    ctx.close()
    assert r["repetidos"] == 0, r
    assert r["parou"], r


def test_codigo_de_gravacao_do_cofre(navegador, servidor):
    """1.97.1: com o cofre aberto, a validação dá o código do banco; o que scripts/cofre_gravar.py cifra com ele só abre com o cofre."""
    import base64
    aes = pytest.importorskip("cryptography.hazmat.primitives.ciphers.aead")
    from cofre_gravar import cifrar
    senha, sal = "cofre-de-teste", b"s" * 16
    chave = hashlib.pbkdf2_hmac("sha256", senha.encode(), sal, 1000)
    man = json.loads((DOCS / "banco" / "manifesto.json").read_text(encoding="utf-8"))
    man["cofre"].update(iteracoes=1000, sal=base64.b64encode(sal).decode(),
                        teste=base64.b64encode(b"i" * 12 + aes.AESGCM(chave).encrypt(b"i" * 12, b"bussola-cofre", None)).decode())
    ctx = _contexto(navegador)
    ctx.route("**/banco/manifesto.json*", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps(man)))
    ctx.route("**/acesso/cofre-bairros.json", lambda r: r.fulfill(status=404, body=""))
    p = ctx.new_page()
    p.goto(f"{servidor}/validacao.html")
    campo = p.locator("#senha-corpo input[type=password]")
    campo.wait_for()
    assert p.locator("#codigo-banco").count() == 0
    campo.fill(senha)
    campo.press("Enter")
    codigo = p.locator("#codigo-banco textarea").input_value(timeout=20000)
    assert codigo.startswith("BUSSOLA1.") and len(codigo) < 400
    dados = {"nome": "Fulano é teste", "n": [1, None]}
    envio = list(cifrar(codigo, dados))
    lido = p.evaluate("""async ([b, c]) => (await import('./js/cofre-chave.js')).abrirArquivo(new Uint8Array(b), c)""", [envio, codigo])
    assert lido == dados
    # 1.102: a chave do cadastro de cada conta vai cifrada para o cofre; com ele aberto, o cadastro de outra conta aparece
    r = p.evaluate("""async (codigo) => {
      const { chaveParaCofre, cifrarRegistro } = await import('./js/cadastro-cifra.js'), { CadastroAssociacao } = await import('./js/cadastrolote.js'), { fecharCofre } = await import('./js/banco.js');
      const k = btoa('q'.repeat(32)).replace(/=+$/, ''), em = '2027-01-01T10:00:00.000Z', antes = window.fetch;
      const ana = { chave_cofre: await chaveParaCofre(k, codigo), lotes: { 'X|1|1': { em, c: await cifrarRegistro(k, 'ana', 'X|1|1', { uso: 'vago', em, por: 'ana' }) }, 'X|1|2': { em, c: await cifrarRegistro(k, 'ana', 'X|1|1', { uso: 'vago', em }) } } };
      window.fetch = async (u, o) => (String(u).includes('cofre-bairros.json') ? new Response(JSON.stringify({ codigo })) : String(u).endsWith('cadastros/indice.json') ? new Response('{"contas":["ana"]}') : String(u).endsWith('cadastros/ana.json') ? new Response(JSON.stringify(ana)) : antes(u, o));
      const c = new CadastroAssociacao('outra'); await c._lerOutras(); const aberto = c.de('X|1|1')?.por, trocado = c.de('X|1|2'), nota = c.situacaoDe('X|1|1');
      fecharCofre(); await new Promise((ok) => setTimeout(ok, 50)); window.fetch = antes; return { aberto, trocado, nota, fechado: c.de('X|1|1') };
    }""", codigo)
    assert r == {"aberto": "ana", "trocado": None, "nota": "Cadastro da conta ana.", "fechado": None}, r
    ctx.close()


def test_mural_da_associacao(mapa):
    """1.99: cada finalidade é uma ficha com o seu mapa; segmento, especialidade e religião filtram os lotes do mapa."""
    r = mapa.evaluate("""async () => {
      const lv = bussola.levantamento, m = lv.mural, $ = (s) => document.querySelector(`#painel-levantamento ${s}`);
      if (document.querySelector('[data-secao=levantamento]').hidden) bussola.abrirPainel('levantamento');
      await lv.mostrarBairros(); await m._seg;
      const visiveis = () => lv._lotesVisiveis(), nomes = (ls) => [...new Set(ls.map((l) => l.f))].sort(), r = {};
      m.todos(true);
      r.todos = [visiveis().length, lv.dados.lotes.length, $('#mu-total').textContent];
      r.fichas = document.querySelectorAll('.mu-ficha').length; r.mapas = document.querySelectorAll('.mu-ficha canvas').length;
      m.segAberto = null; $('.mu-seg li button').click(); // abre o segmento
      $('.mu-seg li:nth-child(2) button').click(); // primeira especialidade
      r.esp = [visiveis().length, nomes(visiveis()), lv.camadaLotes.imageryProvider.lotes.length, +$('.mu-seg li:nth-child(2) b').textContent];
      r.etiqueta = $('.mu-tags button').textContent; $('.mu-tags .limpar').click();
      r.limpo = visiveis().length;
      $('[data-k="a:Religioso"]').click(); $('.mu-seg li button').click(); $('.mu-seg li button').click(); // abre a religião e marca "Todos"
      r.rel = [visiveis().length, nomes(visiveis())]; m.tags.clear();
      $('[data-k="g:Público:so"]').click(); r.so = nomes(visiveis()); $('[data-k="g:Público:so"]').click(); r.volta = visiveis().length;
      m.todos(false); r.nenhum = visiveis().length;
      // marcar liga só para cima: o tipo liga os lotes no mapa e não mexe nos outros tipos
      lv.opcoes.lotes = false; m.grande = 'Misto'; m.atualizar(); $('[data-k="t:Condomínio misto"]').click();
      r.sobe = [lv.opcoes.lotes, nomes(visiveis())];
      // finalidade nova nos dados ganha ficha própria, no fim
      lv.dados.finalidades.push({ nome: 'Em obra', cor: '#6D4C41', n: 0 }); m.atualizar();
      r.ordem = [...document.querySelectorAll('.mu-ficha')].map((x) => x.dataset.ficha).slice(-2); lv.dados.finalidades.pop();
      m.grande = 'Comercial'; m.todos(true); bussola.abrirPainel('levantamento'); lv.mostrar = false; lv.redesenhar();
      return r;
    }""")
    assert r["todos"][0] == r["todos"][1] and r["todos"][2].replace(".", "") == str(r["todos"][1]), r
    assert r["fichas"] >= 7 and r["mapas"] == r["fichas"], r
    comercio = {"Comercial", "Condomínio comercial", "Misto", "Condomínio misto"}
    assert 0 < r["esp"][0] == r["esp"][2] == r["esp"][3] and set(r["esp"][1]) <= comercio and "›" in r["etiqueta"], r
    assert r["limpo"] == r["todos"][0] == r["volta"] and r["rel"][0] > 0 and r["rel"][1] == ["Religioso"], r
    assert r["so"] == ["Institucional / Público"] and r["nenhum"] == 0, r
    assert r["sobe"] == [True, ["Condomínio misto"]], r
    assert r["ordem"] == ["Não identificado", "Em obra"], r


def test_cofre_dos_bairros_na_ficha(navegador, servidor):
    """Com o cofre aberto, os dados de pessoas entram nas colunas do levantamento; fechado, saem e nada é indicado."""
    import base64
    aes = pytest.importorskip("cryptography.hazmat.primitives.ciphers.aead")
    from cofre_gravar import cifrar
    senha, sal = "cofre-de-teste", b"s" * 16
    chave = hashlib.pbkdf2_hmac("sha256", senha.encode(), sal, 1000)
    man = json.loads((DOCS / "banco" / "manifesto.json").read_text(encoding="utf-8"))
    man["cofre"].update(iteracoes=1000, sal=base64.b64encode(sal).decode(),
                        teste=base64.b64encode(b"i" * 12 + aes.AESGCM(chave).encrypt(b"i" * 12, b"bussola-cofre", None)).decode())
    det = json.loads((DOCS / "data" / "levantamento-detalhes.json").read_text(encoding="utf-8"))
    ce = det["empresas"]["colunas"]
    emp = next(e for e in det["empresas"]["linhas"] if isinstance(e["lote"], int))
    dados = {"v": 1, "gerado_em": det["gerado_em"], "unidades": {},
             "lotes": {str(emp["lote"]): {"Nomes no levantamento": "Fulana Inventada"}},
             "empresas": {emp["v"][ce.index("CNPJ")]: {"Telefone": "(62) 0000-1234", "Sócios (Receita Federal)": "Beltrano Inventado"}}}
    arquivos = {}
    ctx = _contexto(navegador)
    ctx.route("**/banco/manifesto.json*", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps(man)))
    ctx.route("**/acesso/cofre-bairros.json*", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps({"codigo": arquivos["codigo"]})) if arquivos else r.fulfill(status=404, body=""))
    ctx.route("**/bairros/pessoas.cofre*", lambda r: r.fulfill(status=200, body=arquivos["pessoas"]) if arquivos else r.fulfill(status=404, body=""))
    p = ctx.new_page()
    p.goto(f"{servidor}/sistema.html")
    p.wait_for_function("window.bussola?.levantamento", timeout=60000)
    ver = """async ([i, cnpj]) => { const lv = bussola.levantamento; await lv.mostrarBairros(); await lv.detalhes();
      const l = lv.dados.lotes[i], ce = lv.dados.empresas.colunas, e = lv.empresasDoLote.get(i).find((v) => v[ce.indexOf('CNPJ')] === cnpj);
      return { pronto: lv.detalhesProntos, nomes: l.v[lv.ix['Nomes no levantamento']] ?? null, tel: e[ce.indexOf('Telefone')] ?? null,
        socios: e[ce.indexOf('Sócios (Receita Federal)')] ?? null, acha: l.busca.includes('fulana inventada'), semLote: lv.semLote.length }; }"""
    alvo = [emp["lote"], emp["v"][ce.index("CNPJ")]]
    fechado = p.evaluate(ver, alvo)
    assert fechado["pronto"] and [fechado[k] for k in ("nomes", "tel", "socios", "acha")] == [None, None, None, False]
    # Cofre aberto com a rede falhando: os campos ficam vazios e a leitura é refeita depois da espera.
    p.evaluate("async (s) => (await import('./js/banco.js')).abrirCofre(s)", senha)
    assert p.evaluate(ver, alvo)["nomes"] is None and p.evaluate("bussola.levantamento.dados._cofreRefazer > Date.now()")
    p.evaluate("bussola.levantamento.dados._cofreRefazer = 1")
    arquivos["codigo"] = p.evaluate("""async (s) => { await (await import('./js/banco.js')).abrirCofre(s); return (await import('./js/cofre-chave.js')).criarCodigo(); }""", senha)
    arquivos["pessoas"] = cifrar(arquivos["codigo"], dados)
    aberto = p.evaluate(ver, alvo)
    assert aberto["pronto"] and aberto["acha"] and aberto["nomes"] == "Fulana Inventada"
    assert aberto["tel"] == "(62) 0000-1234" and aberto["socios"] == "Beltrano Inventado" and aberto["semLote"] == fechado["semLote"]
    # painel: todos os telefones, e-mails, site e redes da empresa; estabelecimento sem CNPJ no lote em "Outros contatos no endereço"
    r = p.evaluate("""async () => {
      const { quadroDoLote } = await import('./js/painellote.js');
      const emp = { CNPJ: '11.222.333/0001-44', 'Nome fantasia': 'LOJA X', 'Razão social': 'X LTDA', Telefone: '(62) 32000001; (62) 990000002', 'E-mail': 'a@x.com.br; b@x.com.br', 'Endereço na Receita': 'RUA C 1, 10', Bairro: 'Jardim América', 'Site e redes': 'https://www.lojax.com.br/; https://www.instagram.com/lojax; javascript:alert(1)' };
      const q = quadroDoLote({ extra: { finalidade: 'Comercial', colunas: [], valores: [], empresas: [emp] }, levantados: ['Fulano', '62 9.9000-0003'], locais: 'Salão Y · (62) 32000004 · y@y.com · https://www.facebook.com/y' });
      const a = (s) => [...q.querySelectorAll(`[data-sec="${s}"] a`)].map((x) => [x.textContent, x.getAttribute('href')]);
      return { emp: a('o0'), lev: a('lev'), local: a('local0'), nome: q.querySelector('[data-sec=local0] .pl-nome').textContent };
    }""")
    assert [h for _, h in r["emp"]] == ["tel:+556232000001", "tel:+5562990000002", "https://wa.me/5562990000002", "mailto:a@x.com.br", "mailto:b@x.com.br", "https://www.lojax.com.br/", "https://www.instagram.com/lojax",
                                         "https://www.google.com/maps/search/?api=1&query=LOJA%20X%2C%20RUA%20C%201%2C%2010%2C%20Jardim%20Am%C3%A9rica%2C%20Goi%C3%A2nia"], r
    assert [x for x, _ in r["emp"]][-3:] == ["lojax.com.br", "Instagram", "Ver no Google Maps"] and r["lev"] == [["(62) 99000-0003", "tel:+5562990000003"], ["WhatsApp?", "https://wa.me/5562990000003"]], r
    assert r["nome"] == "Salão Y" and [h for _, h in r["local"]] == ["tel:+556232000004", "mailto:y@y.com", "https://www.facebook.com/y"], r
    p.evaluate("async () => (await import('./js/banco.js')).fecharCofre()")
    assert p.evaluate(ver, alvo) == fechado
    ctx.close()


def test_proprietario_ou_inquilino_so_com_prova(mapa):
    """Vínculo do ocupante: proprietário só com o mesmo documento ou nome do cadastro; sem prova, cinza e "verificar"."""
    r = mapa.evaluate("""async () => {
      const { vinculoComProva: v } = await import('./js/cadastrolote.js'), { quadroDoLote } = await import('./js/painellote.js');
      const dono = { INSCRICAO: '11111111111111', PROPRIETAR: 'FULANO INVENTADO DE TAL', CPF_CNPJ: '11222333000144' }, com = { tipo: 'comercial', loja: 'LOJA X', nome: 'FULANO INVENTADO DE TAL' };
      const emp = (x) => ({ CNPJ: '99.888.777/0001-66', 'Razão social': 'LOJA X LTDA', ...x });
      const quadro = (o, donos) => quadroDoLote({ extra: null, ocupantes: [o], donos }).querySelector('.pl-marcas');
      const q = quadro({ tipo: 'residencial', nome: 'Beltrana' }, [dono]), s = quadro({ tipo: 'residencial', nome: 'Fulano Inventado de Tál' }, [dono]);
      return { cnpj: v(com, { donos: [dono], empresa: emp({ CNPJ: '11.222.333/0001-44' }) }).vinc, nome: v({ tipo: 'residencial', nome: 'Fulano Inventado de Tal' }, { donos: [dono] }).vinc,
        socio: v(com, { donos: [dono], empresa: emp({ 'Sócios (Receita Federal)': 'FULANO INVENTADO DE TAL (Sócio-Administrador)' }) }),
        outraUnidade: v({ tipo: 'residencial', nome: 'Fulano Inventado de Tal' }, { donos: [dono], insc: '2' }).vinc, varios: v({ tipo: 'residencial', nome: 'Fulano Inventado de Tal' }, { donos: [dono], imoveis: 3 }).vinc,
        cadastrado: v({ vinc: 'inquilino', nome: 'Fulano Inventado de Tal' }, { donos: [dono] }).vinc, verificar: q.textContent, cor: q.lastChild.querySelector('i').style.background, igual: s.textContent };
    }""")
    assert r["cnpj"] == r["nome"] == "proprietario" and r["cadastrado"] == "inquilino"
    assert r["socio"]["vinc"] == "" and "sócio" in r["socio"]["prova"] and r["outraUnidade"] == r["varios"] == ""
    assert r["verificar"] == "Moradorverificar" and r["cor"] == "rgb(141, 148, 155)" and r["igual"] == "MoradorProprietário"


def test_imagem_da_chegada_pedida_antes(navegador, servidor):
    """1.103.0: o satélite de onde a animação termina é pedido antes dela, e o relevo não faz a imagem recomeçar no fim."""
    ctx = _contexto(navegador)
    p = ctx.new_page()
    p.set_default_timeout(180_000)
    pedidos = []
    ctx.on("request", lambda r: "World_Imagery" in r.url and pedidos.append(r.url.split("/tile/")[1]))
    p.goto(f"{servidor}/sistema.html")
    p.wait_for_function("window.bussola && bussola.pronto")
    p.wait_for_function("bussola.globo.relevoAtivo", polling=500)  # internet lenta: o relevo pode chegar depois da animação
    p.wait_for_function("bussola.globo.cena.globe.tilesLoaded", polling=500)
    r = p.evaluate("""async () => { const { blocosDaVista } = await import('./js/adiante.js'), g = bussola.globo, tela = new Set();
      for (const b of g.cena.globe._surface._tilesToRender) for (const { readyImagery: m } of b.data.imagery) if (m?.imageryLayer === g.camadaBase) tela.add([m.level, m.y, m.x].join('/'));
      const previstos = new Set(blocosDaVista({ lon: g.centro[0], lat: g.centro[1], alt: 760, rumo: 0, inclinacao: -52, distancia: 14000 },
        { largura: innerWidth, altura: innerHeight, erroMaximo: 1.5, nivelMaximo: 19 }).map(([n, x, y]) => [n, y, x].join('/')));
      return { tela: [...tela], fora: [...tela].filter((k) => !previstos.has(k)) }; }""")
    ctx.close()
    assert r["tela"] and len(r["fora"]) <= len(r["tela"]) * 0.1, r
    assert set(r["tela"]) <= set(pedidos)
