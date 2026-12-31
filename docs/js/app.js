// Bússola — inicialização e ligação da interface.
import { CFG, VERSAO } from './config.js';
import { $, $$, el, pedirJSON, debounce, aviso, baixarArquivo, fmtNum, fmtGraus, fmtDistancia, paraUTM, memoria } from './util.js';
import { Territorio } from './territorio.js';
import { Globo, noChao } from './globo.js';
import { Camadas } from './camadas.js';
import { Identificar } from './identificar.js';
import { Busca } from './busca.js';
import { Edificios } from './edificios.js';
import { Servicos } from './servicos.js';
import { registrarAcesso } from './registro.js';
import { Medir } from './medir.js';
import { Marcadores } from './marcadores.js';
import { Localizacao } from './localizacao.js';
import { Lotes } from './lotes.js';
import { Levantamento } from './levantamento.js';
import { Poligonos } from './poligonos.js';
import { encerrarSessao, sessaoAindaValida } from './acesso.js';
import { iniciarBanco, cofreDisponivel, cofreAberto, cofreLiberadoAte, relatorioCompleto, zerarWorkers } from './banco.js';
import { ALTURA, faixaAltura, BASE, gravarBase } from './mapavetorial.js';
import { Quadras } from './quadras.js';
import { Drenagem } from './drenagem.js';
import { Geo360 } from './geo360.js';
import { Eleicoes } from './eleicoes.js';
import { Comparador } from './comparar.js';
import { Energia3D } from './energia3d.js';
import { Vias } from './viario.js';
import { Equipamentos } from './equipamentos.js';
import { Segmentos } from './segmentos.js';
import { UnidadesTerritoriais } from './unidades.js';
import { Religiosos } from './religiosos.js';
import { AreasPublicas } from './areaspublicas.js';
import { Particulares } from './particulares.js';
import { RegioesVisita } from './regioes.js';
import { carregarAreas, carregarSegmentos, REALCE } from './mapavetorial.js';
import { Sinaliza } from './sinaliza.js';
import { Arvores } from './arvores.js';
import { CONTORNO, ALTURA_DESENHO } from './banco-desenho.js';
import { restaurarGravacao, gravacaoAberta, gravacaoAte } from './gravacao.js';
import { sincronizarManutencao } from './manutencao.js';
import { relatorio as relatorioDesempenho, zerar as zerarDesempenho } from './desempenho.js';

const Cesium = window.Cesium;
// Botões de edição das divisas (Conselho Tutelar e Zonas Eleitorais), enquanto as divisas não forem travadas.
let botoesEdicao = () => null;
let aplicarEquipamentos = () => {};
let aplicarAreas = () => {}; // Áreas Públicas e Imóveis Públicos (1.90)
/** Interruptores de Eleições: cada subtópico mostra o estado do seu mapa; o título fica ligado se algum estiver. */
let aplicarEleicoes = () => {};
let utMarcado = false;
let sincronizarEleicoes = () => {
  const cam = window.bussola?.camadas; if (!cam) return;
  const g = cam.grupo('eleicoes'); if (!g) return;
  let algum = false;
  for (const lab of g.corpo.querySelectorAll('[data-eleicao]')) { const on = !!cam.grupo(lab.dataset.eleicao)?.ligado; lab.querySelector('input').checked = on; algum ||= on; }
  g.ligado = algum; if (g.liga) g.liga.checked = algum; cam._atualizarConta?.(g);
};
let comercioLigado = false;
let ativMarcado = false;
const aplicarAtividades = () => { const v = ativMarcado && comercioLigado; if (BASE.atividades !== v) { BASE.atividades = v; window.bussola?.refazerMapas?.(); } }; // Grande Equipamento fica no projeto Comércio (1.66)
let sinaliza = null; // edição da sinalização (engrenagem), criada quando o Trânsito carrega
let aplicarSegmentos = () => {};

// Vias e Mobilidade: estado das opções (guardado no aparelho) e o que cada uma liga.
// 1.56: ordem pedida — Semafórica, Fiscalização, Horizontal; o estudo de pontos de ônibus fica em Transporte Coletivo;
// os locais da licitação de 2023 já são radares em funcionamento; sem referências a Mapillary.
const TRANSITO_GRUPOS = [
  ['Sinalização Semafórica', ['semaforos', 'direita_livre', 'estudo_cruzamentos']],
  ['Fiscalização Eletrônica', ['fiscalizacao', 'videomonitoramento']],
  ['Sinalização Horizontal e Dispositivos', ['faixas', 'quebra_molas', 'pare', 'rotatorias', 'retencao', 'setas', 'ciclovias', 'faixas_onibus',
    'estudo_escolas', 'estudo_saude']],
];
const TRANSITO_TRANSPORTE = ['estudo_onibus'];
const TRANSITO_JUNTOS = { semaforos_novos: 'semaforos', faixas_novas: 'faixas', quebra_molas_novos: 'quebra_molas', pare_novos: 'pare',
  radares_fora_set: 'fiscalizacao', licitacao_2023: 'fiscalizacao', cameras_mapillary: 'videomonitoramento', bicicleta: 'ciclovias' };
const TRANSITO_NOMES = { semaforos: 'Cruzamentos semaforizados', direita_livre: 'Direita Livre e Esquerda Livre',
  estudo_cruzamentos: '⚠ Cruzamentos sem semáforo', faixas: 'Faixas de pedestres', quebra_molas: 'Quebra-molas e faixas elevadas',
  pare: 'PARE (parada obrigatória)', rotatorias: 'Rotatórias', retencao: 'Linhas de retenção', setas: 'Setas no pavimento',
  ciclovias: 'Ciclovias, ciclofaixas e sinalização de bicicleta', faixas_onibus: 'Faixas exclusivas de ônibus',
  estudo_escolas: '⚠ Escolas sem faixa de pedestres', estudo_saude: '⚠ Unidades de saúde sem faixa de pedestres', estudo_onibus: '⚠ Pontos de ônibus sem travessia',
  fiscalizacao: 'Radares e lombadas eletrônicas', videomonitoramento: 'Câmeras de monitoramento' };
// 1.65: nada marcado ao abrir; as escolhas valem enquanto o sistema está aberto
const VIAS_ESTADO = { avenidas: false, rotas: false, paradas: false, terminais: false, semAsfalto: false, propostas: false, t: {} };
const viasEstado = () => VIAS_ESTADO;
const viasGravar = () => {};
let viasLigado = false;
let aplicarVias = () => {};

// Módulo Trânsito (transito.js): espera ele se ligar ao globo.
const esperarTransito = async () => {
  for (let i = 0; i < 120 && !(window.BussolaTransito?.indice); i++) await new Promise((ok) => setTimeout(ok, 250));
  if (!window.BussolaTransito?.indice) throw new Error('módulo de trânsito indisponível');
  return window.BussolaTransito;
};
const app = (window.bussola = { versao: VERSAO, pronto: false, erros: [] });
// Medidas de desempenho: bussola.desempenho() no console; bussola.zerarDesempenho() recomeça a contagem.
app.desempenho = () => relatorioCompleto();
app.zerarDesempenho = () => { zerarDesempenho(); zerarWorkers(); };

const estadoAbertura = (texto, erro = false) => {
  const no = $('#abertura-estado');
  no.textContent = texto;
  no.classList.toggle('erro', erro);
  if (erro) $('#abertura .barra').hidden = true;
};

function lerHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  return { v: p.get('v'), b: p.get('b'), t: p.get('t'), ed: p.get('ed'), n: p.get('n'), r: p.get('r'), ind: p.get('ind'), l: p.get('l'), lv: p.get('lv'), eb: p.get('eb') };
}

/**
 * Garante que a versão publicada é a que está aberta: lê a versão no servidor (sem cache) e, se for mais nova
 * que a carregada, atualiza o service worker, limpa o que estiver guardado de páginas e código e recarrega uma vez.
 */
async function conferirVersaoNova() {
  try {
    const texto = await (await fetch(`js/config.js?nc=${Date.now()}`, { cache: 'no-store' })).text();
    const publicada = (texto.match(/VERSAO = '([^']+)'/) || [])[1];
    if (!publicada || publicada === VERSAO) { sessionStorage.removeItem('bussola:recarregou'); return; }
    if (sessionStorage.getItem('bussola:recarregou') === publicada) return; // já tentou: não entra em ciclo
    sessionStorage.setItem('bussola:recarregou', publicada);
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.update().catch(() => {});
    for (const k of (await caches?.keys?.()) || []) if (!k.startsWith('bussola-dados')) await caches.delete(k);
    location.reload();
  } catch { /* sem rede: segue com a versão aberta */ }
}

async function iniciar() {
  if (!Cesium) throw new Error('A biblioteca do globo (CesiumJS) não carregou. Verifique a conexão e recarregue.');
  // Guarda no aparelho o banco local e os dados (abre de imediato nas próximas vezes).
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  conferirVersaoNova();
  estadoAbertura('Abrindo o banco de dados local…');
  // Dados do Mapa Fácil guardados no próprio site: o sistema deixa de depender do servidor da Prefeitura.
  const banco = await iniciarBanco();
  estadoAbertura('Carregando o território de Goiânia…');
  const [geo, catalogo, bairros, lugares, manifesto, satelite] = await Promise.all([
    pedirJSON(`${CFG.dados}territorio.geojson`),
    pedirJSON(`${CFG.dados}camadas.json`),
    pedirJSON(`${CFG.dados}bairros.json`),
    pedirJSON(`${CFG.dados}lugares.json`),
    pedirJSON(`${CFG.dados}manifest.json`).catch(() => ({})),
    pedirJSON(`${CFG.dados}satelite.json`).catch(() => ({ versoes: [] })), // datas anteriores do satélite (Esri Wayback)
  ]);
  catalogo.banco = banco;
  catalogo.satelite = satelite.versoes || [];
  catalogo.bairros = bairros.bairros; // nomes de bairro no mapa desenhado
  const territorio = new Territorio(geo);
  const hash = lerHash();

  estadoAbertura('Montando o globo…');
  const globo = new Globo(territorio, catalogo);
  // Conteúdos próprios de alguns projetos do painel Camadas (os módulos são criados logo abaixo).
  /**
   * Bloco de painel próprio: subtítulo com interruptor e os itens dele. Cada botão guarda só o seu estado e o item vale
   * com o subtítulo ligado (1.79). Um item só: o interruptor do subtítulo é o próprio item. `aplicar` recebe { chave: vale }.
   */
  const blocoItens = (titulo, itens, aplicar) => {
    const est = {}, no = el('div', { class: 'bloco-itens' }), unico = itens.length === 1;
    const mudou = () => aplicar(Object.fromEntries(itens.map(([k]) => [k, geral.checked && (unico || !!est[k])])));
    const geral = el('input', { type: 'checkbox', onchange: mudou });
    no.append(el('label', { class: 'linha-chave' }, el('span', {}, el('strong', {}, titulo)), el('span', { class: 'interruptor' }, geral, el('span', {}))));
    if (!unico) for (const [k, rot] of itens) no.append(el('label', { class: 'item-marcacao' }, el('input', { type: 'checkbox', onchange: (e) => { est[k] = e.target.checked; mudou(); } }), el('span', {}, rot)));
    return no;
  };
  const areasOp = {}, equipOp = {}; // o que vale em Áreas Públicas e nas áreas de Comércio e Serviços
  const especiais = {
    // Base Cadastral: opções do desenho cadastral da cidade inteira.
    base: (caixa) => {
      // itens logo abaixo do título do projeto: nível de subtítulo, com interruptor (1.47)
      const op = (k, titulo) => el('label', { class: 'linha-chave' }, el('span', {}, el('strong', {}, titulo)),
        el('span', { class: 'interruptor' }, el('input', { type: 'checkbox', checked: !!BASE[k], onchange: (e) => { BASE[k] = e.target.checked; gravarBase(); app.refazerMapas?.(); aplicarSegmentos(); } }), el('span', {})));
      caixa.append(op('ruas', 'Nomes das ruas'), op('quadras', 'Quadras'), op('lotes', 'Lotes'), op('divisas', 'Divisas dos bairros'),
        op('nomesBairros', 'Nomes dos bairros'),
        op('segmentos', 'Segmentos de Logradouro'), op('npo', 'Número Predial Oficial')); // Cadastro de Atividade Econômica foi para Comércio (1.82)
    },
    baseLigar: (ligado) => { BASE.ligado = ligado; gravarBase(); app.refazerMapas?.(); aplicarSegmentos(); },
    // Sistema Viário: destaque amarelo das avenidas e vias principais sobre o satélite (desligável).
    // Vias e Mobilidade: avenidas, transporte coletivo, vias sem asfalto e propostas, e a sinalização de trânsito.
    viario: async (caixa) => {
      const est = viasEstado();
      const chave = (titulo, ligado, aoMudar, sub = false) => el('label', { class: `linha-chave${sub ? ' dren-sub-linha' : ''}` },
        el('span', {}, sub ? titulo : el('strong', {}, titulo)),
        el('span', { class: 'interruptor' }, el('input', { type: 'checkbox', checked: !!ligado, onchange: (e) => aoMudar(e.target.checked) }), el('span', {})));
      const mudar = (k) => (v) => { est[k] = v; viasGravar(est); aplicarVias(); };
      const marcar = (x) => { x.setAttribute('data-tc', '1'); return x; };
      const porEngrenagem = (linha, k) => {
        const eng = el('button', { class: 'engrenagem', type: 'button', title: 'Incluir esta sinalização no mapa (clique de novo para sair)', onclick: (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          const ligado = sinaliza?.alternar(k);
          caixa.querySelectorAll('.engrenagem.ativa').forEach((x) => x.classList.remove('ativa'));
          if (ligado) eng.classList.add('ativa');
        } }, '⚙');
        linha.append(eng);
        return linha;
      };
      const tc = [marcar(chave('Terminais de ônibus', est.terminais, mudar('terminais'), true)), marcar(chave('Rotas de ônibus', est.rotas, mudar('rotas'), true)), marcar(chave('Pontos e paradas de ônibus', est.paradas, mudar('paradas'), true)),
        porEngrenagem(marcar(chave(TRANSITO_NOMES.estudo_onibus, est.t.estudo_onibus, (v) => { est.t.estudo_onibus = v; viasGravar(est); aplicarVias(); }, true)), 'estudo_onibus')];
      est.g ||= {};
      const transporte = [chave('Transporte Coletivo', !!est.g.transporte, (v) => { est.g.transporte = v; aplicarVias(); }), ...tc]; // portão (1.79)
      caixa.append(
        chave('Avenidas e Eixos Principais', est.avenidas, mudar('avenidas')),
        chave('Vias Sem Asfalto', est.semAsfalto, mudar('semAsfalto')),
        chave('Vias Sem Abertura', est.propostas, mudar('propostas')));
      const T = await esperarTransito();
      for (const [g, itens] of TRANSITO_GRUPOS) {
        const presentes = itens.filter((k) => T.indice.camadas.some((x) => x.chave === k));
        const subs = [];
        // 1.79: o título do grupo é portão — os itens guardam só o seu estado
        est.g ||= {};
        const geral = chave(g, !!est.g[g], (v) => { est.g[g] = v; aplicarVias(); });
        caixa.append(geral);
        for (const k of presentes) {
          const linha = chave(TRANSITO_NOMES[k] || k, est.t[k], (v) => {
            est.t[k] = v; aplicarVias();
          }, true);
          if (!['ciclovias', 'faixas_onibus'].includes(k)) porEngrenagem(linha, k); // rotas não têm engrenagem
          subs.push(linha); caixa.append(linha);
        }
      }
      caixa.append(...transporte); // Transporte Coletivo por último, com as rotas, os pontos e o estudo
    },
    viarioLigar: (ligado) => { viasLigado = ligado; aplicarVias(); },
    // Mapas de eleição: Zonas Eleitorais (TSE) e Conselho Tutelar (regiões e locais da eleição de 2023).
    eleitoral: () => {}, // editar e salvar divisas: na ficha da zona, à direita (1.58)
    // Eleições (1.79): cada interruptor guarda só o seu estado; o título é portão dos dois mapas
    eleicoes: (caixa) => {
      const sub = (chave, titulo) => {
        const inp = el('input', { type: 'checkbox', checked: false, onchange: (e) => camadas.ligar(chave, e.target.checked) });
        return el('label', { class: 'linha-chave', dataset: { eleicao: chave } }, el('span', {}, el('strong', {}, titulo)), el('span', { class: 'interruptor' }, inp, el('span', {})));
      };
      caixa.append(sub('eleitoral', 'Zonas Eleitorais'), sub('conselho', 'Conselho Tutelar'));
    },
    eleicoesLigar: () => aplicarEleicoes(),
    eleitoralLigar: (ligado) => { if (!ligado) eleicoes.pararEdicao(); aplicarEleicoes(); },
    conselhoLigar: (ligado) => { if (!ligado) eleicoesCT.pararEdicao(); aplicarEleicoes(); },
    // Trânsito: um botão por camada (semáforos, faixas, quebra-molas, PARE, rotatórias, ciclovias, fiscalização…)
    conselho: () => {},
    cadastro: (caixa) => {
      // Ordem (1.48): Opacidade, Áreas públicas, Edificações e Uso do Solo (3D + Planta + Uso do Solo), Condomínios, demais.
      // Subtítulo com interruptor; itens com marcação, mostrados ao clicar no nome do subtítulo.
      const blocoAreas = blocoItens('Áreas Públicas e Imóveis Públicos', [['v', 'Praças, parques e áreas verdes'], ['M', 'Municipal'], ['E', 'Estadual'], ['F', 'Federal']],
        (op) => { Object.assign(areasOp, op); aplicarAreas(); });
      // Imóveis Particulares: Condomínios (prédios em 3D com a barra de pavimentos e os lotes), acima dos demais itens
      const partic = el('div', { class: 'sub-extra' }), ed = el('div', { class: 'predios-item' });
      edificios.montarEm(ed); partic.append(ed);
      setTimeout(() => {
        const corpo = caixa.closest('.tema-corpo') || caixa.parentElement;
        const sub = (n) => [...(corpo?.querySelectorAll('.compartimento') || [])].find((x) => x.dataset.sub === n);
        const circ = sub('Circunscrição do Registro de Imóveis');
        if (circ) circ.after(blocoAreas); else caixa.append(blocoAreas);
        const ip = sub('Imóveis Particulares');
        if (ip) { ip.insertBefore(partic, ip.children[1] || null); ip.classList.remove('unico'); ip.querySelectorAll(':scope > ul.arvore').forEach((u) => { u.hidden = false; }); } else caixa.append(partic);
      }, 0);
    },
    comercio: (caixa) => {
      const chave = el('input', { type: 'checkbox', checked: !!BASE.eq_grande, onchange: (e) => {
        BASE.eq_grande = e.target.checked; aplicarEquipamentos(); } }); // aparece com o título ligado (1.79)
      caixa.append(el('label', { class: 'linha-chave' }, el('span', {}, el('strong', {}, 'Grande Equipamento')), el('span', { class: 'interruptor' }, chave, el('span', {}))));
      // Cadastro de Atividade Econômica (1.82: veio da Base Cadastral, sem mudar o que mostra); o título é portão
      const ativ = el('input', { type: 'checkbox', checked: ativMarcado, onchange: (e) => { ativMarcado = e.target.checked; aplicarAtividades(); } });
      caixa.append(el('label', { class: 'linha-chave' }, el('span', {}, el('strong', {}, 'Cadastro de Atividade Econômica')), el('span', { class: 'interruptor' }, ativ, el('span', {}))));
      // Áreas (1.90): as de painel próprio entram na ordem pedida, entre as que vêm das fontes do projeto
      const eq = (op) => { Object.assign(equipOp, op); aplicarEquipamentos(); };
      const propria = {
        'Segurança': blocoItens('Segurança', [['gcm', 'Guarda Civil Municipal']], eq),
        Esporte: blocoItens('Esporte', [['espInst', 'Instalações esportivas'], ['espArea', 'Áreas com destinação esportiva'], ['espCampo', 'Campos e quadras (vistos em imagem)'], ['espLazer', 'Lazer e playground'], ['espAcad', 'Academias ao ar livre']], eq),
        Cultura: blocoItens('Cultura', [['cultura', 'Cultura']], eq),
        'Assistência Social': blocoItens('Assistência Social', [['assist', 'CRAS e CREAS']], eq),
      };
      const particular = (k, rot) => el('div', { class: 'sub-extra' }, el('label', { class: 'item-marcacao mostrar' },
        el('input', { type: 'checkbox', onchange: (e) => eq({ [k]: e.target.checked }) }), el('span', {}, rot)));
      setTimeout(() => {
        const corpo = caixa.closest('.tema-corpo') || caixa.parentElement;
        const sub = (n) => propria[n] || [...(corpo?.querySelectorAll('.compartimento') || [])].find((x) => x.dataset.sub === n);
        for (const n of ['Segurança', 'Saúde', 'Educação', 'Esporte', 'Cultura', 'Assistência Social', 'Comércio de Produtos', 'Comércio de Serviços', 'Outros Serviços Públicos', 'Religioso']) { const no = sub(n); if (no) corpo.append(no); }
        sub('Saúde')?.append(particular('saudePart', 'Saúde particular'));
        sub('Educação')?.append(particular('escolaPart', 'Escolas particulares'));
      }, 0);
    },
    comercioLigar: (ligado) => { comercioLigado = ligado; aplicarEquipamentos(); aplicarAtividades(); },
    cadastroLigar: (ligado) => { BASE.cadastroLigado = ligado; aplicarAreas(); aplicarEquipamentos(); },
    // Drenagem Pluvial: base própria da A.M.C. (bocas de lobo, galerias, pontos de inspeção e análises).
    drenagem: (caixa) => drenagem.montarEm(caixa),
    drenagemLigar: (ligado) => { drenagem.ligar(ligado).catch(() => {}); },
    // Geo360 (atualização 2024-2025): condomínios, Planta de Valores, risco geológico e equipamentos municipais.
    geo360: (caixa) => geo360.montarEm(caixa),
    // Regulação e Zonas: Unidades Territoriais do Simplifica Goiânia (1.72)
    regulacao: (caixa) => {
      const inp = el('input', { type: 'checkbox', onchange: (e) => { utMarcado = e.target.checked; unidadesT.definir(utMarcado && !!camadas.grupo('legislacao')?.ligado); } });
      caixa.append(el('label', { class: 'linha-chave' }, el('span', {}, el('strong', {}, 'Unidades Territoriais (Simplifica Goiânia)')), el('span', { class: 'interruptor' }, inp, el('span', {}))));
    },
    regulacaoLigar: (ligado) => { unidadesT.definir(ligado && utMarcado); }, // título é portão (1.79)
    geo360Ligar: (ligado) => { geo360.ligar(ligado).catch(() => {}); },
  };
  const camadas = new Camadas(globo, catalogo, $('#lista-camadas'), { especiais });
  const identificar = new Identificar(globo, camadas, territorio);
  const eleicoes = new Eleicoes({ globo, identificar });
  const eleicoesCT = new Eleicoes({ globo, identificar }); // Conselho Tutelar: instância própria, para os dois mapas poderem ficar ligados (1.79)
  app.eleicoesCT = eleicoesCT;
  aplicarEleicoes = () => {
    const t = !!camadas.grupo('eleicoes')?.ligado, z = t && !!camadas.grupo('eleitoral')?.ligado, c = t && !!camadas.grupo('conselho')?.ligado;
    if (eleicoes.modo !== (z ? 'zonas' : '')) eleicoes.definir(z ? 'zonas' : '').catch(() => {});
    if (eleicoesCT.modo !== (c ? 'conselho' : '')) eleicoesCT.definir(c ? 'conselho' : '').catch(() => {});
    levantamento.definirEleicao(c ? 'ct' : z ? 'geral' : '').catch(() => {});
  };
  const drenagem = new Drenagem({ globo, identificar });
  const geo360 = new Geo360({ globo, identificar });
  const servicos = new Servicos({ globo, identificar });
  camadas.servicos = servicos;
  const edificios = new Edificios(globo, identificar);
  const medir = new Medir(globo, $('#painel-medir'));
  const marcadores = new Marcadores(globo, identificar, medir, $('#painel-marcadores'));
  const busca = new Busca({ globo, identificar, territorio, bairros: bairros.bairros, lugares: lugares.lugares, edificios });
  identificar.acoes.marcar = (ponto, nome) => marcadores.adicionar(ponto, nome);
  const poligonos = new Poligonos(globo, identificar, $('#painel-marcadores'));
  marcadores.poligonos = poligonos;
  identificar.acoes.editarPoligono = (dados) => poligonos.doLote(dados);
  const sessao = window.bussolaSessao || { login: 'anonimo', nome: '' };
  const lotes = new Lotes({ globo, bairros: bairros.bairros, raiz: $('#painel-lotes') });
  const levantamento = new Levantamento({ globo, identificar, raiz: $('#painel-levantamento'), sessao });
  lotes.edificios = edificios;
  levantamento.aoEdificacoes = (id, nome, ligado, aneis) => edificios.definirBairro(id, nome, ligado, aneis).then(() => lotes._desenharChips());
  // Os locais de votação só aparecem com o projeto Zonas Eleitorais ligado.
  levantamento.opcoes.eleicao = '';
  const localizacao = new Localizacao({ globo, camadas, territorio, botaoGps: $('#nav-local') });
  // Equipamentos do Geo360 (Guarda Civil, Cultura, Assistência Social) também entram na busca, pelo nome.
  geo360.lugares().then((extra) => { if (extra.length) busca.acrescentarLugares(extra); }).catch(() => {});
  Object.assign(app, { drenagem, geo360, globo, camadas, identificar, servicos, edificios, medir, marcadores, poligonos, localizacao, lotes, levantamento, eleicoes, busca, territorio, catalogo, manifesto, sessao });

  const bases = globo.basesDisponiveis();
  const baseInicial = bases.some((b) => b.chave === hash.b) ? hash.b : globo.basePadrao;
  await globo.definirBase(baseInicial);
  CONTORNO.cor = baseInicial === 'mapa' ? '#000000' : '#FFFFFF';

  // -------------------------------------------------------------- painéis
  const painel = $('#painel');
  let painelAberto = null;
  const abrirPainel = (nome) => {
    painelAberto = painelAberto === nome ? null : nome;
    painel.hidden = !painelAberto;
    for (const s of $$('#painel > section')) s.hidden = s.dataset.secao !== painelAberto;
    for (const b of $$('[data-painel]')) b.setAttribute('aria-pressed', String(b.dataset.painel === painelAberto));
    if (painelAberto) $('#painel-titulo').textContent = $(`#painel > [data-secao="${painelAberto}"]`).dataset.titulo;
    if (painelAberto === 'camadas') camadas.atualizarEscala();
    if (painelAberto === 'levantamento') levantamento.mostrarBairros().catch((e) => aviso(`Levantamento indisponível: ${e.message}`, 'alerta'));
    if (painelAberto !== 'medir') medir.cancelar();
    if (painelAberto !== 'marcadores') marcadores.cancelarPedido();
  };
  app.abrirPainel = abrirPainel;
  $$('[data-painel]').forEach((b) => b.addEventListener('click', () => abrirPainel(b.dataset.painel)));
  $('#painel-fechar').addEventListener('click', () => abrirPainel(painelAberto));

  // --------------------------------------------------------- bases e épocas
  const creditoBase = (chave) => {
    const b = bases.find((x) => x.chave === chave);
    if (chave === 'satelite') return 'Satélite: Esri, Maxar, Earthstar Geographics';
    if (b?.tipo === 'historico' && b.url) return `${b.titulo}: Esri Wayback${b.fonte ? `, ${b.fonte}` : ''}`;
    if (b?.tipo === 'foto' || b?.tipo === 'historico') return `${b.titulo}: ortofoto da Prefeitura de Goiânia (banco local)`;
    if (chave === 'mapa') return 'Mapa: Prefeitura de Goiânia, relevo Copernicus DEM';
    return `${(b?.titulo || '').replace(' (cartografia municipal)', '')}: Prefeitura de Goiânia`;
  };
  const seletorData = $('#satelite-data');
  const marcarBase = () => {
    for (const b of $$('#lista-bases button, #epocas button')) b.setAttribute('aria-checked', String(b.dataset.base === globo.chaveBase));
    seletorData.value = bases.find((b) => b.chave === globo.chaveBase)?.tipo === 'historico' ? globo.chaveBase : '';
    $('#rotulo-esq').textContent = bases.find((b) => b.chave === globo.chaveBase)?.curto || '';
    // O mapa desenhado e o Mapa Básico já trazem ruas e nomes: a camada por cima do satélite sai.
    if (globo.camadaRealce) { globo.camadaRealce.show = !['basico', 'mapa'].includes(globo.chaveBase); globo.redesenhar(); }
    servicos.definirFundo(globo.chaveBase); // nomes dos marcadores: brancos no satélite, pretos no mapa sem fotos
    if (edificios.ativo) edificios._construir?.(); // número no teto com as cores do fundo
    if (levantamento.dados) levantamento.redesenhar(); // número do lote: uma vez só, conforme o fundo
  };
  const trocarBase = async (chave) => {
    try { await globo.definirBase(chave); marcarBase(); atualizarLink();
      // delimitações: brancas no satélite, pretas no mapa; redesenha as camadas ligadas com a cor nova
      const cor = chave === 'mapa' ? '#000000' : '#FFFFFF';
      if (CONTORNO.cor !== cor) { CONTORNO.cor = cor; for (const [k] of camadas.porTema) if (camadas._desenhadas(k).size) camadas._aplicar(k);
        app.areasPublicas?.redesenhar(); app.particulares?.redesenhar(); }
    }
    catch (e) { aviso(`Não foi possível carregar essa imagem: ${e.message}`, 'alerta'); }
  };
  app.trocarBase = trocarBase;
  const descricao = { satelite: 'fotografia atual (Esri)', foto: 'ortofoto da Prefeitura', vetor: 'sem fotos: quadras, ruas e relevo', mapa: 'cartografia oficial com lotes' };
  const historicas = bases.filter((b) => b.tipo === 'historico');
  for (const b of bases.filter((x) => x.tipo !== 'historico')) {
    $('#lista-bases').append(el('button', { role: 'radio', dataset: { base: b.chave }, onclick: () => trocarBase(b.chave) },
      el('strong', {}, b.titulo.replace(' (cartografia municipal)', '')), el('small', {}, descricao[b.tipo])));
  }
  // Ortofotos anteriores da Prefeitura guardadas no banco: uma opção por ano.
  seletorData.append(el('option', { value: '' }, historicas.length ? 'Escolher uma data…' : 'Indisponível'),
    ...historicas.map((b) => el('option', { value: b.chave },
      `${b.titulo.replace('Satélite de ', '').replace('Foto aérea de ', 'Ortofoto ')}${b.fonte ? ` · ${b.fonte}` : ''}${b.resolucao ? ` · ${String(b.resolucao).replace('.', ',')} m` : ''}`)));
  seletorData.disabled = !historicas.length;
  seletorData.addEventListener('change', () => trocarBase(seletorData.value || globo.basePadrao));
  for (const b of bases.filter((x) => ['satelite', 'foto', 'mapa'].includes(x.chave))) {
    $('#epocas').append(el('button', { role: 'radio', dataset: { base: b.chave }, title: b.titulo, onclick: () => trocarBase(b.chave) }, b.curto));
  }
  marcarBase();

  const seletor = $('#comparar');
  seletor.append(el('option', { value: '' }, 'Sem comparação'),
    ...bases.filter((b) => b.tipo !== 'historico').map((b) => el('option', { value: b.chave }, b.titulo)),
    historicas.length ? el('optgroup', { label: 'Fotos aéreas de outros anos' },
      historicas.map((b) => el('option', { value: b.chave }, b.titulo))) : null);
  const divisor = $('#divisor');
  const moverDivisor = (fracao) => {
    const f = Math.min(0.95, Math.max(0.05, fracao));
    const area = $('#globo').getBoundingClientRect();
    divisor.style.left = `${area.left + area.width * f}px`;
    globo.definirDivisor(f);
  };
  seletor.addEventListener('change', async () => {
    try {
      await globo.definirComparacao(seletor.value || null);
      divisor.hidden = !seletor.value;
      $('#rotulo-dir').textContent = bases.find((b) => b.chave === seletor.value)?.curto || '';
      if (seletor.value) moverDivisor(0.5);
    } catch (e) { aviso(`Comparação indisponível: ${e.message}`, 'alerta'); }
  });
  const pega = $('#divisor .pega');
  pega.addEventListener('pointerdown', (ev) => {
    pega.setPointerCapture(ev.pointerId);
    const area = $('#globo').getBoundingClientRect();
    const mover = (e) => moverDivisor((e.clientX - area.left) / area.width);
    pega.addEventListener('pointermove', mover);
    pega.addEventListener('pointerup', () => pega.removeEventListener('pointermove', mover), { once: true });
  });
  pega.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    moverDivisor(globo.cena.splitPosition + (e.key === 'ArrowLeft' ? -0.03 : 0.03));
  });
  window.addEventListener('resize', () => { if (!divisor.hidden) moverDivisor(globo.cena.splitPosition); });

  // ------------------------------------------- nomes, relevo, máscara, 3D
  const realce = $('#realce-liga');
  realce.checked = false; // 1.65: o mapa abre sempre limpo (o endereço não religa "Ruas e quadras")
  realce.addEventListener('change', () => { globo.definirRealce(realce.checked); marcarBase(); atualizarLink(); });
  globo.definirRealce(realce.checked);

  // Quadras (5 km) e lotes (3 km) pela altura da câmera, com os seus números (1.90): ao cruzar uma dessas
  // alturas, os mapas desenhados (fundo Mapa, Ruas e quadras e lotes) são refeitos para a nova faixa.
  // A altura é lida a cada quadro desenhado (barato) — o evento "camera.changed" não dispara em toda mudança de vista.
  ALTURA.camera = globo.camera.positionCartographic.height;
  let faixa = faixaAltura(ALTURA.camera);
  // Número das quadras: marcadores de tela, por cima de lotes e construções 3D (docs/js/quadras.js).
  const quadras = new Quadras({ globo });
  app.quadras = quadras;
  const novasQuadras = () => quadras.atualizar();
  novasQuadras();
  // Relevo ligado/desligado ou exagero mudado: marcadores de tela voltam a ficar em cima do chão desenhado.
  globo.aoMudarRelevo(() => {
    novasQuadras();
    for (let i = 0; i < globo.viewer.dataSources.length; i++) {
      for (const ent of globo.viewer.dataSources.get(i).entities.values) if (ent.ll) ent.position = noChao(ent.ll[0], ent.ll[1]);
    }
    globo.redesenhar();
  });
  // Refaz os mapas desenhados (fundo Mapa, Ruas e quadras, números das quadras e lotes por bairro).
  const refazerVetoriais = app.refazerMapas = () => {
    novasQuadras();
    if (globo.chaveBase === 'mapa') globo.definirBase('mapa').catch(() => {});
    // A Base Cadastral é desenhada na camada "Ruas e quadras": ligada a Base, a camada entra junto (1.35).
    REALCE.ligado = realce.checked;
    const precisa = realce.checked || BASE.ligado || BASE.atividades; // 1.81; atividades em Comércio (1.82)
    if (globo.camadaRealce) globo.definirRealce(false);
    if (precisa) globo.definirRealce(true);
    marcarBase();
    lotes._atualizarCamada?.();
  };
  levantamento.aoMudarFiltroMapa = refazerVetoriais;
  levantamento.aoMudarNumeros = refazerVetoriais; // número do lote sai do levantamento dentro dos bairros da Associação
  let faixaProp = -1;
  globo.cena.postRender.addEventListener(() => {
    ALTURA.camera = globo.camera.positionCartographic.height;
    // Glebas (5 km) e Saneamento (10 km): refaz ao cruzar essas alturas; lotes de Imóveis Particulares: 5 e 3 km (1.90)
    const fp = ALTURA.camera > 10000 ? 2 : ALTURA.camera > 5000 ? 1 : 0;
    app.particulares?.conferirAltura();
    ALTURA_DESENHO.camera = ALTURA.camera;
    if (fp !== faixaProp) { faixaProp = fp; if (camadas._desenhadas('Mapa_UsoDoSoloNew').size) camadas._aplicar('Mapa_UsoDoSoloNew');
      if (camadas._desenhadas('Mapa_Sanemanento').size) camadas._aplicar('Mapa_Sanemanento'); } // saneamento: abaixo de 10 km
    const f = faixaAltura(ALTURA.camera);
    if (f === faixa) return;
    faixa = f;
    refazerVetoriais();
    if (levantamento.dados) levantamento.redesenhar();
  });
  marcarBase();

  const relevo = $('#relevo-liga');
  const ligarRelevo = async (ligado) => {
    try { await globo.definirRelevo(ligado); }
    catch { aviso('O serviço de relevo não respondeu; o globo segue sem altitude.', 'alerta'); }
    relevo.checked = globo.relevoAtivo;
  };
  relevo.addEventListener('change', () => { ligarRelevo(relevo.checked).then(atualizarLink); });
  $('#exagero').addEventListener('input', (e) => {
    $('#exagero-valor').textContent = `${String(e.target.value).replace('.', ',')}×`;
    globo.definirExagero(+e.target.value);
  });
  $('#mascara').addEventListener('input', (e) => {
    $('#mascara-valor').textContent = `${e.target.value}%`;
    globo.camadaMascara.alpha = e.target.value / 100;
    globo.redesenhar();
  });

  // Opções da busca: Ruas e quadras e Lotes por bairro (com Edificações 3D por bairro).
  const opcoesBusca = $('#busca-opcoes'), botaoOpcoes = $('#busca-opcoes-botao');
  const abrirOpcoes = (abre) => { opcoesBusca.hidden = !abre; botaoOpcoes.setAttribute('aria-expanded', String(abre)); };
  botaoOpcoes.addEventListener('click', () => abrirOpcoes(opcoesBusca.hidden));
  document.addEventListener('pointerdown', (e) => { if (!opcoesBusca.hidden && !e.target.closest('#caixa-busca')) abrirOpcoes(false); });
  app.abrirOpcoesBusca = abrirOpcoes;
  $('#busca').addEventListener('input', () => abrirOpcoes(false));

  edificios.aoMudar = () => atualizarLink();
  camadas.aoMudar = () => atualizarLink();
  camadas.aoPortao = (g) => { if (['edificacoes', 'comercio'].includes(g.chave)) aplicarEquipamentos(); };
  // 1.65: o mapa abre sempre limpo — o endereço só guarda a posição, o fundo e o relevo
  // if (hash.t) camadas.restaurarDe(hash.t);
  lotes.aoMudar = () => atualizarLink();
  // if (hash.l) lotes.restaurar(hash.l);
  levantamento.aoMudar = () => atualizarLink();
  // if (hash.lv === '1') levantamento.mostrarBairros().catch(() => {});

  // ----------------------------------------------------------- navegação
  const rad = Cesium.Math.toRadians;
  $('#nav-bussola').addEventListener('click', () => globo.orbitar({ rumo: 0 }));
  $('#nav-3d').addEventListener('click', () => globo.orbitar({ inclinacao: globo.camera.pitch < rad(-80) ? rad(-45) : rad(-90) }));
  $('#nav-mais').addEventListener('click', () => globo.orbitar({ fator: 0.55 }));
  $('#nav-menos').addEventListener('click', () => globo.orbitar({ fator: 1.8 }));
  $('#nav-inclina-mais').addEventListener('click', () => globo.orbitar({ dInclinacao: rad(12) }));
  $('#nav-inclina-menos').addEventListener('click', () => globo.orbitar({ dInclinacao: rad(-12) }));
  $('#nav-inicio').addEventListener('click', () => globo.irParaInicio(1.6));
  // Logomarca viva (Pássaro Guia), dentro da caixa da busca: ao clicar, o pássaro salta e bate as asas e o mapa
  // centraliza o Jardim América inteiro, de cima e com o norte para cima; parado,
  // de tempos em tempos ele ajeita as penas ou pia.
  const passaro = $('#marca-passaro .amc-bird');
  const animar = (cls, ms) => { if (!passaro) return; passaro.classList.remove(cls); void passaro.getBoundingClientRect(); passaro.classList.add(cls); setTimeout(() => passaro.classList.remove(cls), ms); };
  $('#marca-passaro').addEventListener('click', (e) => {
    const b = e.currentTarget;
    b.classList.remove('voa'); void b.offsetWidth; b.classList.add('voa');
    setTimeout(() => b.classList.remove('voa'), 2200);
    animar('flap', 2080); animar('chirp', 600); // 4 batidas de asa (8 × 0,26 s)
    const ja = bairros.bairros.find((x) => x.id === '000400000015');
    if (ja?.e) globo.voarPara({ extensao: ja.e, inclinacao: -90, rumo: 0, distancia: 3800, duracao: 1.6 });
    else globo.irParaInicio(1.6);
  });
  setInterval(() => { if (document.visibilityState === 'visible') animar(Math.random() < 0.5 ? 'ruffle' : 'chirp', 1000); }, 9000);
  $('#nav-foto').addEventListener('click', async () => {
    const blob = await globo.capturar();
    if (blob) baixarArquivo(`bussola-${new Date().toISOString().slice(0, 10)}.png`, blob);
  });
  $('#nav-local').addEventListener('click', () => localizacao.alternar());
  $('#btn-sair').addEventListener('click', () => {
    localizacao.parar();
    encerrarSessao();
    location.replace('index.html');
  });

  // ---------------------------------------------------- cliques e cursor
  // Energia: postes 3D em toda Goiânia (no lugar dos marcadores de poste e de iluminação).
  const energia3d = new Energia3D({ globo, identificar });
  camadas.energia3d = energia3d;
  camadas.geo360 = geo360;
  // Vias e Mobilidade: desenho próprio (viario.js) + avenidas (Base) + sinalização de trânsito (transito.js).
  const segmentos = new Segmentos({ globo, identificar });
  app.segmentos = segmentos;
  aplicarSegmentos = () => { if (BASE.ligado && BASE.segmentos) carregarSegmentos().then(() => app.refazerMapas?.()); segmentos.definir(!!(BASE.ligado && BASE.segmentos)); };
  aplicarSegmentos();
  const equipamentos = new Equipamentos({ globo, identificar });
  const unidadesT = new UnidadesTerritoriais({ globo, identificar });
  const religiosos = new Religiosos({ globo, identificar }); camadas.religiosos = religiosos; // templos (1.81)
  const regioesV = new RegioesVisita({ globo, identificar, levantamento }); levantamento.regioes = regioesV; app.regioes = regioesV; // regiões de visita (1.89)
  carregarAreas().then(() => app.refazerMapas?.()); // classificação das áreas públicas e parques que faltam (1.72)
  const areasPublicas = new AreasPublicas({ globo }); app.areasPublicas = areasPublicas;
  aplicarAreas = () => { const on = !!BASE.cadastroLigado; areasPublicas.definir(Object.fromEntries(['v', 'M', 'E', 'F'].map((k) => [k, on && !!areasOp[k]]))).catch(() => {}); };
  const particulares = new Particulares({ globo }); app.particulares = particulares;
  const particOp = { casas: false, vazios: false, condominios: false };
  camadas.aoParticulares = (op) => { Object.assign(particOp, op); particulares.definir(particOp); };
  edificios.aoMarcar = () => aplicarEquipamentos();
  // barra de pavimentos: com um mínimo escolhido, só os lotes dos prédios que passam no filtro (centro de cada prédio)
  particulares.filtroPredios = () => (edificios.minimo > 0 ? edificios.lista.filter((e) => e.p >= edificios.minimo && e.uso !== 'horizontal').map((e) => e.c) : null);
  edificios.aoFiltrar = debounce(() => { if (particulares.visivel.condominios) particulares.redesenhar(); }, 250);
  BASE.cadastroLigado = false; // o projeto Cadastro Imobiliário começa desligado (mapa limpo)
  aplicarEquipamentos = () => { const on = !!BASE.cadastroLigado, ip = on && !!camadas.grupo('edificacoes')?.subLig?.has('Imóveis Particulares');
    // Condomínios (1.90): prédios em 3D em qualquer altura e o lote de cada um (horizontal ou vertical) até 5 km
    const cond = !!edificios.marcado && ip;
    if (edificios.marcado !== undefined && cond !== edificios.cidade) edificios.ligar(cond);
    particOp.condominios = cond; particulares.definir(particOp);
    const sv = comercioLigado, q = (k) => sv && !!equipOp[k], temSub = (n) => sv && !!camadas.grupo('comercio')?.subLig?.has(n);
    geo360.definirEquipamentos({ gcm: q('gcm'), cultura: q('cultura'), assist: q('assist') }).catch(() => {});
    return equipamentos.definir({ grande: comercioLigado && !!BASE.eq_grande, educacao: false, saude: false, social: false,
      escolaPart: temSub('Educação') && q('escolaPart'), saudePart: temSub('Saúde') && q('saudePart'),
      espInst: q('espInst'), espArea: q('espArea'), espCampo: q('espCampo'), espLazer: q('espLazer'), espAcad: q('espAcad') }).catch(() => {}); };
  aplicarEquipamentos();
  const arvores = new Arvores({ globo, aoMudar: () => { if (camadas._desenhadas('Mapa_MeioAmbiente').size) camadas._aplicar('Mapa_MeioAmbiente'); } });
  identificar.arvores = arvores;
  const vias = new Vias({ globo, identificar });
  esperarTransito().then((T) => { sinaliza = new Sinaliza({ globo, identificar, transito: T, nomes: TRANSITO_NOMES }); app.sinaliza = sinaliza; }).catch(() => {});
  app.vias = vias;
  // 1.79: uma aplicação de cada vez (cliques seguidos se atropelavam e uma camada podia ficar ligada depois de desligada)
  let filaVias = Promise.resolve();
  aplicarVias = () => (filaVias = filaVias.then(() => aplicarViasAgora()).catch(() => {}));
  const aplicarViasAgora = async () => {
    const est = viasEstado(), on = viasLigado;
    if (BASE.avenidas) { BASE.avenidas = false; gravarBase(); app.refazerMapas?.(); } // 1.59: eixos em azul, em camada própria
    const gr = (k) => !!est.g?.[TRANSITO_GRUPOS.find(([, l]) => l.includes(k))?.[0]], tcOn = !!est.g?.transporte;
    vias.definir({ corredores: on && !!est.t.faixas_onibus && gr('faixas_onibus'), eixos: on && est.avenidas, terminais: on && tcOn && !!est.terminais, rotas: on && tcOn && est.rotas, paradas: on && tcOn && est.paradas, semAsfalto: on && est.semAsfalto, propostas: on && est.propostas });
    const T = await esperarTransito().catch(() => null);
    if (!T) return;
    for (const cam of T.indice.camadas) {
      if (TRANSITO_NOMES[cam.chave]) cam.titulo = TRANSITO_NOMES[cam.chave];
      if (cam.chave.startsWith('estudo_')) cam.icone = 'alerta';
      const k = TRANSITO_JUNTOS[cam.chave] || cam.chave;
      // faixas exclusivas de ônibus: desenhadas nos blocos do mapa (viario.js), não como centenas de linhas soltas
      const quer = k !== 'faixas_onibus' && on && !!est.t[k] && (TRANSITO_GRUPOS.some(([g2, l]) => l.includes(k) && est.g?.[g2]) || (TRANSITO_TRANSPORTE.includes(k) && est.g?.transporte));
      if (k === 'videomonitoramento') cam.cor = '#FF00FF'; // câmeras em rosa (1.56)
      if (quer !== T.ligada(cam.chave)) await T.ligar(cam.chave, quer);
      if (quer) sinaliza?.aplicar(cam.chave); // exclusões, mudanças de lugar e de ângulo salvas
    }
  };
  esperarTransito().then((T) => { for (const cam of T.indice.camadas) { if (TRANSITO_NOMES[cam.chave]) cam.titulo = TRANSITO_NOMES[cam.chave]; if (cam.chave.startsWith('estudo_')) cam.icone = 'alerta'; } }).catch(() => {});
  app.energia3d = energia3d;
  const maos = new Cesium.ScreenSpaceEventHandler(globo.cena.canvas);
  // Ctrl + clique: o lote abre numa janela própria, ao lado das outras, para comparar (até 3).
  botoesEdicao = () => (CFG.conselhoEditavel ? el('div', { class: 'linha-botoes' },
    el('button', { class: 'botao', onclick: async (e) => {
      if (eleicoes.editando) { eleicoes.pararEdicao(); e.target.textContent = 'Editar divisas'; return; }
      await eleicoes.iniciarEdicao(); e.target.textContent = 'Parar a edição'; } }, 'Editar divisas'),
    el('button', { class: 'botao-texto', onclick: () => eleicoes.salvarEdicao() }, 'Salvar divisas')) : null);
  const comparador = new Comparador({ globo, identificar });
  app.comparador = comparador;
  maos.setInputAction((ev) => {
    const ponto = globo.pontoNaTela(ev.position);
    if (ponto) comparador.abrir(ponto).catch(() => {});
  }, Cesium.ScreenSpaceEventType.LEFT_CLICK, Cesium.KeyboardEventModifier.CTRL);
  maos.setInputAction((ev) => {
    const ponto = globo.pontoNaTela(ev.position);
    if (regioesV.modo && regioesV.aoClicarPonto(ponto)) return; // divisão de região de visita
    if (arvores.movendo && arvores.aoClicarPonto(ponto)) return; // árvore: novo local
    if (sinaliza && (sinaliza.modo || sinaliza.mover) && sinaliza.aoClicarPonto(ponto)) return; // engrenagem: incluir ou reposicionar sinalização
    if (poligonos.desenho) { poligonos.clique(ponto); return; }
    if (medir.ativo) { medir.clique(ponto); return; }
    if (marcadores.aguardando) { if (ponto) marcadores.adicionar(ponto); return; }
    const pego = globo.cena.pick(ev.position);
    edificios.limparSelecao();
    if (pego?.id?.alca) return; // alças de edição: tratadas no arrastar
    // Trânsito: a ficha do objeto (semáforo, faixa, radar…) na janela de informações do sistema.
    if (pego?.id?.transito && window.BussolaTransito) {
      const T = window.BussolaTransito, f = T.linhas(pego.id);
      // 1.56: sem referências a Mapillary (nome, fonte e link)
      const semM = (x) => String(x ?? '').replace(/\s*[-–(]?\s*(detec\w+ (do|no|pelo) )?Mapillary\)?/gi, '').replace(/\s+novos?\b|\s+novas?\b/gi, '').trim();
      f.titulo = semM(f.titulo);
      f.linhas = f.linhas.filter(([r, v]) => !/mapillary/i.test(`${r} ${v}`) && !/^fonte$/i.test(String(r).trim())).map(([r, v]) => [r, v]);
      T._destacar(pego.id);
      identificar.abrir({ titulo: f.titulo, subtitulo: 'Vias e Mobilidade · Goiânia', ponto });
      identificar.corpo.textContent = '';
      identificar.corpo.append(identificar.tabela(f.linhas.filter(([, v]) => !/^https?:\/\//.test(String(v))).map(([r, v]) => [r, String(v)])));
      const links = f.linhas.filter(([, v]) => /^https?:\/\//.test(String(v)));
      if (links.length) identificar.corpo.append(el('div', { class: 'linha-botoes centro' }, ...links.map(([r, v]) => el('a', { class: 'botao-texto', href: String(v), target: '_blank', rel: 'noopener' }, r))));
      const edicao = pego.id.billboard ? sinaliza?.botoesExistente(pego.id) : null; // girar, reposicionar, excluir (1.62)
      if (edicao) identificar.corpo.append(edicao);
      return;
    }
    if (regioesV.aoClicar(pego) || sinaliza?.aoClicar(pego) || religiosos.aoClicar(pego) || vias.aoClicar(pego) || equipamentos.aoClicar(pego) || energia3d.aoClicar(pego) || poligonos.aoClicar(pego) || edificios.aoClicar(pego) || servicos.aoClicar(pego) || marcadores.aoClicar(pego) || drenagem.aoClicar(ponto) || equipamentos.aoClicarPonto(ponto) || unidadesT.aoClicarPonto(ponto) || vias.aoClicarPonto(ponto) || segmentos.aoClicarPonto(ponto) || geo360.aoClicar(ponto) || levantamento.aoClicar(pego, ponto)) return;
    if (eleicoes.aoClicar(ponto) || eleicoesCT.aoClicar(ponto)) return; // mapa de eleição ligado: zona ou região inteira, nunca quadra ou lote
    if (ponto) identificar.emPonto(ponto);
  }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
  maos.setInputAction(() => {
    if (poligonos.desenho) { poligonos.desfazer(); poligonos.concluirDesenho(); return; }
    if (medir.ativo) { medir.desfazer(); medir.concluir(); }
  }, Cesium.ScreenSpaceEventType.LEFT_DOUBLE_CLICK);
  maos.setInputAction((ev) => {
    if (poligonos.aoBotaoDireito(globo.cena.pick(ev.position))) return;
    if (medir.ativo) medir.desfazer();
  }, Cesium.ScreenSpaceEventType.RIGHT_CLICK);
  // Edição de polígonos: arrastar vértices.
  maos.setInputAction((ev) => { if (poligonos.editando) poligonos.aoPressionar(globo.cena.pick(ev.position)); }, Cesium.ScreenSpaceEventType.LEFT_DOWN);
  maos.setInputAction(() => { poligonos.aoSoltar(); }, Cesium.ScreenSpaceEventType.LEFT_UP);

  let quadro = 0, ultimaPos = null;
  const st = { coord: $('#st-coord'), utm: $('#st-utm'), alt: $('#st-alt'), olho: $('#st-olho'), escala: $('#st-escala') };
  const atualizarCursor = () => {
    quadro = 0;
    const p = ultimaPos && globo.pontoNaTela(ultimaPos);
    if (!p) { st.coord.textContent = '—'; return; }
    if (medir.ativo) medir.mover(p);
    const u = paraUTM(p.lon, p.lat);
    st.coord.textContent = fmtGraus(p.lat, p.lon);
    st.utm.textContent = `UTM 22S  E ${fmtNum(u.e)}  N ${fmtNum(u.n)}`;
    st.alt.textContent = globo.relevoAtivo ? `Terreno ${fmtNum(p.alt / (globo.cena.verticalExaggeration || 1))} m` : 'Relevo desligado';
  };
  maos.setInputAction((ev) => {
    ultimaPos = ev.endPosition;
    if (poligonos.arrasto || poligonos.desenho) poligonos.aoMover(globo.pontoNaTela(ev.endPosition));
    if (!quadro) quadro = requestAnimationFrame(atualizarCursor);
  }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

  const agulha = $('#agulha');
  globo.cena.postRender.addEventListener(() => {
    agulha.setAttribute('transform', `rotate(${-Cesium.Math.toDegrees(globo.camera.heading)} 20 20)`);
  });
  const aoParar = debounce(() => {
    st.olho.textContent = `Câmera a ${fmtDistancia(globo.camera.positionCartographic.height)}`;
    const escala = globo.escala();
    st.escala.textContent = escala ? `Escala ~1:${fmtNum(Math.round(escala / (escala > 5000 ? 500 : 50)) * (escala > 5000 ? 500 : 50))}` : '';
    $('#nav-3d').textContent = globo.camera.pitch < rad(-80) ? '3D' : '2D';
    if (painelAberto === 'camadas') camadas.atualizarEscala();
    atualizarLink();
  }, 200);
  globo.camera.moveEnd.addEventListener(aoParar);


  // ---------------------------------------------------------------- sobre
  // Dados complementares (cofre): senha informada aqui libera por 24 horas, para este usuário, em todo o mapa.
  // Banco de dados gravável: reabre se a liberação de 24 horas ainda vale e junta os pedidos de manutenção.
  restaurarGravacao().then((ok) => { if (!ok) return null; montarCofreSobre(); return sincronizarManutencao().then(() => levantamento.dados && levantamento.redesenhar()); }).catch(() => {});
  const montarCofreSobre = () => {
    const caixa = $('#cofre-sobre');
    caixa.textContent = '';
    if (!cofreDisponivel()) { caixa.append(el('p', { class: 'nota' }, 'Este banco não tem dados complementares cifrados.')); return; }
    const ate = cofreLiberadoAte();
    caixa.append(el('p', { class: 'nota' }, cofreAberto()
      ? `🔓 Liberados${ate ? ` até ${ate.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}` : ''} para esta conta.`
      : '🔒'));
    const ateG = gravacaoAte();
    caixa.append(el('p', { class: 'nota' }, gravacaoAberta()
      ? `💾 Gravação no banco de dados liberada${ateG ? ` até ${ateG.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}` : ''}.`
      : '💾 🔒'));
  };
  montarCofreSobre();
  $('#sobre-usuario').textContent = sessao.nome ? `Conectado como ${sessao.nome} (${sessao.login}).` : '';
  const etapas = manifesto.etapas || {};
  const data = manifesto.atualizado_em ? new Date(manifesto.atualizado_em).toLocaleDateString('pt-BR') : '—';
  $('#sobre-dados').append(...[
    ['Dados extraídos em', data],
    ['Área de Goiânia', `${fmtNum(territorio.goiania.area_km2, 1)} km² (base municipal)`],
    ['Municípios limítrofes', territorio.vizinhos.map((v) => v.nome).join(', ')],
    ['Temas do portal', fmtNum(etapas.camadas?.temas_portal ?? catalogo.temas.filter((t) => t.oficial).length)],
    ['Camadas disponíveis', fmtNum(catalogo.temas.reduce((s, t) => s + t.camadas.filter((c) => !c.grupo).length, 0))],
    ['Bairros no índice', fmtNum(bairros.bairros.length)],
    ['Versão', VERSAO],
  ].flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]));

  // ----------------------------------------------------------------- link
  function atualizarLink() {
    if (!app.pronto) return;
    const p = new URLSearchParams();
    p.set('v', globo.visao());
    if (globo.chaveBase !== globo.basePadrao) p.set('b', globo.chaveBase);
    const t = camadas.serializar();
    if (t) p.set('t', t);
    if (edificios.cidade) p.set('ed', '1');
    const eb = edificios.serializarBairros();
    if (eb) p.set('eb', eb);
    if (realce.checked) p.set('n', '1');
    const l = lotes.serializar();
    if (l) p.set('l', l);
    if (levantamento.ativo) p.set('lv', '1');
    if (!globo.relevoAtivo) p.set('r', '0');
    history.replaceState(null, '', `#${p.toString().replace(/%2C/g, ',').replace(/%3A/g, ':').replace(/%7C/g, '|')}`);
  }

  // -------------------------------------------------------------- teclado
  document.addEventListener('keydown', (e) => {
    if (poligonos.ocupado && (e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); poligonos.desfazer(); return; }
    if (poligonos.ocupado && e.key === 'Escape' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) {
      if (poligonos.desenho) poligonos.cancelarDesenho(); else poligonos.concluirEdicao();
      return;
    }
    const digitando = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
    if (e.key === 'Escape') {
      if (medir.ativo) medir.cancelar(); else if (marcadores.aguardando) marcadores.cancelarPedido(); else identificar.fechar();
      return;
    }
    if (digitando || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '/') { e.preventDefault(); $('#busca').focus(); }
    else if (e.key === 'n' || e.key === 'N') globo.orbitar({ rumo: 0 });
    else if (e.key === 'u' || e.key === 'U') $('#nav-3d').click();
    else if (e.key === 'r' || e.key === 'R') globo.irParaInicio(1.6);
    else if (e.key === 'g' || e.key === 'G') localizacao.alternar();
    else if (e.key === '+' || e.key === '=') globo.orbitar({ fator: 0.55 });
    else if (e.key === '-') globo.orbitar({ fator: 1.8 });
    else if (e.key === 'Enter' && medir.ativo) medir.concluir();
  });

  // ------------------------------------------------------------- abertura
  // Filtros da Associação: o núcleo do levantamento começa a baixar durante o voo de chegada e é montado
  // assim que o globo fica livre, para o painel abrir pronto (os detalhes das fichas vêm depois, por trás).
  levantamento.associacaoDoAcesso().then((a) => { if (a) levantamento.precarregar(); }).catch(() => {});
  estadoAbertura('Pronto. Voando até Goiânia…');
  $('#abertura').classList.add('sai');
  setTimeout(() => $('#abertura').remove(), 900);
  if (hash.v && globo.aplicarVisao(hash.v)) globo.liberarLimites();
  else { await globo.chegada(); globo.liberarLimites(); }
  app.pronto = true;
  camadas.montarTodos().catch(() => {}); // contagem de itens certa em todos os projetos
  aoParar();
  (window.requestIdleCallback || ((f) => setTimeout(f, 1200)))(() => {
    levantamento.associacaoDoAcesso().then((a) => a && levantamento.carregar()).catch(() => {});
  }, { timeout: 4000 });

  // Relevo e edifícios entram depois do primeiro quadro, para o globo abrir rápido.
  if (hash.r !== '0') await ligarRelevo(true);
  // if (hash.ed === '1') await edificios.ligar(true);
  for (const id of []) { // 1.65: prédios por bairro não são religados ao abrir (era hash.eb)
    const b = bairros.bairros.find((x) => x.id === id);
    if (b) edificios.definirBairro(id, b.n, true).catch(() => {});
  }
  // Usuário removido ou com senha trocada perde o acesso também nos aparelhos já conectados.
  // Abertura com sessão lembrada (sem passar pelo login): um registro por sessão do navegador.
  try {
    if (!sessionStorage.getItem('bussola:registrado')) { sessionStorage.setItem('bussola:registrado', '1'); registrarAcesso(sessao, 'abertura'); }
  } catch { /* sem armazenamento */ }
  sessaoAindaValida(sessao).then((ok) => { if (!ok) { encerrarSessao(); location.replace('index.html'); } });
  if (!memoria.ler('bussola:visto', false)) {
    aviso('Clique em qualquer ponto de Goiânia para ver lote, quadra, bairro e cadastro.', 'info', 7000);
    memoria.gravar('bussola:visto', true);
  }
}

window.addEventListener('error', (e) => app.erros.push(String(e.message)));
window.addEventListener('unhandledrejection', (e) => app.erros.push(String(e.reason?.message || e.reason)));

iniciar().catch((e) => {
  console.error(e);
  app.erros.push(String(e.message || e));
  estadoAbertura(`Não foi possível abrir o mapa: ${e.message || e}`, true);
});
