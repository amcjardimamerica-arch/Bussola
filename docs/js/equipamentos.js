// Equipamentos públicos na Base Cadastral (1.39), como marcadores com ícone:
//  - Grande equipamento (Mapa_PontosNotaveis/2: estádios, terminais, centros administrativos…), no centro da área;
//  - Educação municipal (Mapa_PontosNotaveis/0) e Saúde (Mapa_PontosNotaveis/1);
//  - Segurança, cultura e assistência social (Geo360: Guarda Civil Municipal, Cultura, CRAS e CREAS).
// Ficam em "Imóveis públicos (azul)". O clique abre a ficha do equipamento.
import { consultarOuServidor } from './banco.js';
import { CFG } from './config.js';
import { noChao } from './globo.js';
import { ProvedorCanvas, Quadro } from './mapavetorial.js';
import { fmtNum, el, imagemUnica } from './util.js';

// Grande Equipamento (1.68): em vez de um ícone, a ÁREA de ocupação de cada equipamento (preenchida) e, em volta, a
// sua área de influência (faixa translúcida); a cor muda com o tamanho da área ocupada.
const CLASSES_GE = [
  { ate: 5000, cor: '#FFD600', nome: 'até 5 mil m²' },
  { ate: 20000, cor: '#FF9100', nome: 'de 5 mil a 20 mil m²' },
  { ate: 100000, cor: '#FF1744', nome: 'de 20 mil a 100 mil m²' },
  { ate: Infinity, cor: '#D500F9', nome: 'acima de 100 mil m²' },
];
const classeGE = (m2) => CLASSES_GE.find((c) => m2 <= c.ate);
/** Raio da área de influência (m): cresce com a raiz da área ocupada, entre 40 m e 400 m. */
const influenciaGE = (m2) => Math.max(40, Math.min(400, 0.6 * Math.sqrt(m2)));
const R_T = 6378137, mxT = (lon) => (lon * Math.PI / 180) * R_T, myT = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI / 180) / 2)) * R_T;

// 1.81: delimitação do lote de cada escola (azul) e estabelecimento de saúde (vermelho) particular: o lote do cadastro
// que contém o ponto, desenhado nos blocos do mapa a partir de 2 km
class ProvedorLotesDosPontos extends ProvedorCanvas {
  constructor(grupos, retangulo) { super({ retangulo, nivelMinimo: 9 }); this.grupos = grupos; }
  async requestImage(x, y, nivel) {
    if (nivel < 13) return this._tela(); // ver ProvedorImoveis (1.91.2)
    const ret = this._grade.tileXYToNativeRectangle(x, y, nivel), T = nivel < 14 ? this._T * 2 : this._T, q = new Quadro(ret, T), tela = this._tela(), g = tela.getContext('2d');
    if (T !== this._T) tela.width = tela.height = T;
    const dentroRet = (p) => p[0] >= ret.west && p[0] <= ret.east && p[1] >= ret.south && p[1] <= ret.north;
    const pts = this.grupos.flatMap(({ cor, lista }) => lista.filter((e) => dentroRet(e.m)).map((e) => ({ cor, m: e.m })));
    if (!pts.length) return tela;
    const lotes = await consultarOuServidor('Feature_Base', 0, { f: 'json', where: '1=1', outFields: 'OBJECTID', geometry: [ret.west, ret.south, ret.east, ret.north].join(','),
      geometryType: 'esriGeometryEnvelope', inSR: '3857', outSR: '3857', spatialRel: 'esriSpatialRelIntersects', returnGeometry: 'true' }).then((r) => r.features || []).catch(() => []);
    const dentro = (aneis, px, py) => { let d = false; for (const a of aneis) for (let i = 0, j = a.length - 1; i < a.length; j = i++) if ((a[i][1] > py) !== (a[j][1] > py) && px < ((a[j][0] - a[i][0]) * (py - a[i][1])) / (a[j][1] - a[i][1]) + a[i][0]) d = !d; return d; };
    g.lineJoin = 'round';
    for (const p of pts) {
      const lote = lotes.find((f) => f.geometry?.rings && dentro(f.geometry.rings, p.m[0], p.m[1]));
      if (!lote) continue;
      g.beginPath(); q.caminho(g, lote.geometry.rings);
      g.strokeStyle = '#000000'; g.lineWidth = nivel >= 17 ? 4 : 3; g.stroke(); g.strokeStyle = p.cor; g.lineWidth = nivel >= 17 ? 2.4 : 1.6; g.stroke();
    }
    return tela;
  }
}

class ProvedorGrandes extends ProvedorCanvas {
  constructor(lista, retangulo) { super({ retangulo, nivelMinimo: 9 }); this.lista = lista; }
  async requestImage(x, y, nivel) {
    const ret = this._grade.tileXYToNativeRectangle(x, y, nivel), T = this._T, q = new Quadro(ret, T), tela = this._tela(), g = tela.getContext('2d');
    const mpp = (ret.east - ret.west) / T, folga = 450;
    g.lineJoin = 'round';
    for (const e of this.lista) {
      if (e.b[2] < ret.west - folga || e.b[0] > ret.east + folga || e.b[3] < ret.south - folga || e.b[1] > ret.north + folga) continue;
      g.beginPath(); q.caminho(g, e.m);
      // área de influência: faixa translúcida em volta da área ocupada
      g.globalAlpha = 0.22; g.strokeStyle = e.classe.cor; g.lineWidth = Math.min(160, (2 * e.raio) / mpp); g.stroke();
      // área de ocupação
      g.globalAlpha = 0.6; g.fillStyle = e.classe.cor; g.fill('evenodd');
      g.globalAlpha = 1; g.strokeStyle = '#000000'; g.lineWidth = 1.2; g.stroke();
    }
    return tela;
  }
}

const Cesium = window.Cesium;
const TIPOS = {
  grande: { titulo: 'Grande equipamento', cor: '#FF6D00', letra: '★' },
  educacao: { titulo: 'Equipamento de educação municipal', cor: '#1565c0', letra: 'E' },
  saude: { titulo: 'Equipamento de saúde', cor: '#c62828', letra: '+' },
  social: { titulo: 'Segurança, cultura e assistência social', cor: '#6a1b9a', letra: 'S' },
  // 1.72 (pacote de pendências): escolas e saúde particulares (Imóveis Particulares) e esporte (Acessibilidade e Serviços)
  escolaPart: { titulo: 'Escola particular', cor: '#0D47A1', letra: 'E', arq: 'escolas_particulares' },
  saudePart: { titulo: 'Estabelecimento de saúde particular', cor: '#B71C1C', letra: '+', arq: 'saude_particular' },
  espInst: { titulo: 'Instalação esportiva', cor: '#1B5E20', letra: '⚽', arq: 'esporte', grupo: 'Instalação esportiva de grande equipamento' },
  espArea: { titulo: 'Área com destinação esportiva', cor: '#2E7D32', letra: '⚽', arq: 'esporte', grupo: 'Área pública com destinação esportiva' },
  espCampo: { titulo: 'Campo ou quadra (visto em imagem)', cor: '#388E3C', letra: '⚽', arq: 'esporte', grupo: 'Área pública com campo ou quadra visível em imagem' },
  espLazer: { titulo: 'Lazer e playground', cor: '#00897B', letra: '☺', arq: 'esporte', grupo: 'Área pública de lazer ou playground' },
  espAcad: { titulo: 'Academia ao ar livre', cor: '#00695C', letra: '♥', arq: 'esporte', grupo: 'Academia ao ar livre' },
};
const icones = new Map();
function icone(tipo) {
  if (icones.has(tipo)) return icones.get(tipo);
  const t = TIPOS[tipo], c = document.createElement('canvas'); c.width = c.height = 44;
  const g = c.getContext('2d');
  g.fillStyle = t.cor; g.strokeStyle = '#ffffff'; g.lineWidth = 3;
  // 1.66: Grande Equipamento em círculo laranja com estrela branca (o quadrado azul-escuro parecia um quadrado preto)
  g.beginPath(); g.arc(22, 22, 18, 0, Math.PI * 2); g.fill(); g.stroke();
  g.fillStyle = '#ffffff'; g.font = `800 ${t.letra === '★' ? 24 : t.letra.length > 1 ? 15 : 20}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(t.letra, 22, 23);
  icones.set(tipo, c);
  return c;
}
const centro = (rings) => {
  let a = 0, x = 0, y = 0;
  const r = rings[0] || [];
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const f = r[j][0] * r[i][1] - r[i][0] * r[j][1]; a += f; x += (r[j][0] + r[i][0]) * f; y += (r[j][1] + r[i][1]) * f; }
  return a ? [x / (3 * a), y / (3 * a)] : r[0];
};

export class Equipamentos {
  constructor({ globo, identificar }) {
    Object.assign(this, { globo, identificar });
    this.fonte = new Cesium.CustomDataSource('equipamentos-base');
    globo.viewer.dataSources.add(this.fonte);
    this.op = Object.fromEntries(Object.keys(TIPOS).map((k) => [k, false]));
    this.dados = {};
  }

  async _carregar(tipo) {
    if (this.dados[tipo]) return this.dados[tipo];
    const q = (id, geo) => consultarOuServidor('Mapa_PontosNotaveis', id, { f: 'json', where: '1=1', outFields: '*', outSR: '4326', returnGeometry: 'true' })
      .then((r) => (r.features || []).map((f) => ({ c: geo === 'area' ? centro(f.geometry?.rings || []) : [f.geometry?.x, f.geometry?.y], a: f.attributes }))
        .filter((x) => x.c && x.c[0] != null)).catch(() => []);
    let lista = [];
    if (TIPOS[tipo].arq) {
      const d = await fetch(`${CFG.dados}servicos/${TIPOS[tipo].arq}.json`).then((r) => r.json()).catch(() => ({ itens: [] }));
      lista = d.itens.filter((e) => !TIPOS[tipo].grupo || e.grupo === TIPOS[tipo].grupo).map((e) => ({ c: [e.lon, e.lat], a: e }));
      this.dados[tipo] = lista;
      return lista;
    }
    if (tipo === 'grande') lista = await q(2, 'area');
    else if (tipo === 'educacao') lista = await q(0, 'ponto');
    else if (tipo === 'saude') lista = await q(1, 'ponto');
    else {
      const d = await fetch(`${CFG.dados}geo360/equipamentos.json`).then((r) => r.json()).catch(() => ({ equipamentos: [] }));
      lista = (d.equipamentos || []).map((e) => ({ c: e.c, a: { Nome: e.n, Tipo: e.t, Endereço: e.e, Bairro: e.b, CEP: e.cep } }));
    }
    this.dados[tipo] = lista;
    return lista;
  }

  async definir(op) {
    Object.assign(this.op, op);
    const vez = (this._vez = (this._vez || 0) + 1);
    const listas = await Promise.all(Object.keys(TIPOS).filter((k) => k !== 'grande').map(async (k) => [k, this.op[k] ? await this._carregar(k) : []]));
    const grandes = this.op.grande ? await this._grandes() : null;
    if (vez !== this._vez) return;
    if (this.camadaGrandes) { this.globo.viewer.imageryLayers.remove(this.camadaGrandes, true); this.camadaGrandes = null; }
    this._prontos = grandes;
    if (this.camadaLotesPts) { this.globo.viewer.imageryLayers.remove(this.camadaLotesPts, true); this.camadaLotesPts = null; }
    const comLote = [['escolaPart', '#2962FF'], ['saudePart', '#FF1744']].filter(([k]) => this.op[k]).map(([k, cor]) => ({ cor, lista: (listas.find(([t]) => t === k)?.[1] || []).map((e) => ({ m: [mxT(e.c[0]), myT(e.c[1])] })) }));
    if (comLote.length) { this.camadaLotesPts = this.globo.viewer.imageryLayers.addImageryProvider(new ProvedorLotesDosPontos(comLote, this.globo.ret)); }
    if (grandes) { this.camadaGrandes = this.globo.viewer.imageryLayers.addImageryProvider(new ProvedorGrandes(grandes, this.globo.ret)); this.globo.organizarPilha?.(); }
    this.fonte.entities.suspendEvents();
    this.fonte.entities.removeAll();
    for (const [k, lista] of listas) for (const it of lista) {
      const ent = this.fonte.entities.add({ position: noChao(it.c[0], it.c[1]),
        billboard: { image: imagemUnica(icone(k)), width: k === 'grande' ? 26 : ['escolaPart', 'saudePart'].includes(k) ? 11 : 22, height: k === 'grande' ? 26 : ['escolaPart', 'saudePart'].includes(k) ? 11 : 22, disableDepthTestDistance: Number.POSITIVE_INFINITY,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, k === 'grande' ? 40000 : 12000) } });
      ent.equipamento = { tipo: k, a: it.a, c: it.c };
    }
    this.fonte.entities.resumeEvents();
    this.globo.redesenhar();
  }

  /** Áreas dos grandes equipamentos (Mapa_PontosNotaveis/2), com a classe de tamanho e o raio de influência. */
  _grandes() {
    return (this._listaGrandes ||= consultarOuServidor('Mapa_PontosNotaveis', 2, { f: 'json', where: '1=1', outFields: '*', outSR: '4326', returnGeometry: 'true' })
      .then((r) => (r.features || []).filter((f) => f.geometry?.rings?.length).map((f) => {
        const ll = f.geometry.rings, m = ll.map((anel) => anel.map(([x, y]) => [mxT(x), myT(y)]));
        // área pelo contorno (em metros no terreno): a do cadastro vem em unidade que varia
        let area = 0; for (const anel of ll) { let s = 0; for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) s += (anel[j][0] * 106600) * (anel[i][1] * 110600) - (anel[i][0] * 106600) * (anel[j][1] * 110600); area += Math.abs(s) / 2; }
        const xs = m.flat().map((v) => v[0]), ys = m.flat().map((v) => v[1]);
        return { a: f.attributes, ll, m, area, classe: classeGE(area), raio: influenciaGE(area), b: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
      })).catch(() => []));
  }

  /** Clique dentro da área de um grande equipamento: abre a janela dele. */
  aoClicarPonto(ponto) {
    if (!this.op.grande || !ponto || !this._prontos) return false;
    const dentro = (aneis, x, y) => { let d = false; for (const a of aneis) for (let i = 0, j = a.length - 1; i < a.length; j = i++) if ((a[i][1] > y) !== (a[j][1] > y) && x < ((a[j][0] - a[i][0]) * (y - a[i][1])) / (a[j][1] - a[i][1]) + a[i][0]) d = !d; return d; };
    const e = this._prontos.find((x) => dentro(x.ll, ponto.lon, ponto.lat));
    if (!e) return false;
    const id = this.identificar, nome = String(e.a.nm_gre || e.a.nm || 'Grande equipamento').trim();
    id.abrir({ titulo: nome, subtitulo: 'Grande equipamento · Comércio', ponto });
    id.corpo.textContent = '';
    id.corpo.append(id.tabela([['Nome', nome], ['Área de ocupação', `${fmtNum(Math.round(e.area))} m²`], ['Faixa de tamanho', e.classe.nome],
      ['Área de influência (raio)', `${fmtNum(Math.round(e.raio))} m`]]));
    return true;
  }

  aoClicar(pego) {
    const e = pego?.id?.equipamento;
    if (!e) return false;
    const a = e.a || {};
    const nome = a.Nome || a.nm || a.nome || a.NOME || a.nm_equip || a.Name || a.tipo || TIPOS[e.tipo].titulo;
    const id = this.identificar;
    id.abrir({ titulo: String(nome), subtitulo: `${TIPOS[e.tipo].titulo} · Goiânia`, ponto: { lon: e.c[0], lat: e.c[1], alt: NaN } });
    id.corpo.textContent = '';
    const fora = /^(OBJECTID|FID|Shape|shape|created|last_edited|GlobalID|id$|lon$|lat$|fonte$|origem_da_coordenada$)/;
    id.corpo.append(id.tabela(Object.entries(a).filter(([k, v]) => v != null && String(v).trim() !== '' && !fora.test(k)).map(([k, v]) => [k.replace(/_/g, ' '), Array.isArray(v) ? v.join('; ') : typeof v === 'boolean' ? (v ? 'Sim' : 'Não') : String(v)])));
    if (a.fonte) id.corpo.append(el('p', { class: 'nota' }, `Fonte: ${a.fonte}`));
    return true;
  }
}
