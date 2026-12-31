// Cadastro Imobiliário (1.90): áreas e imóveis públicos e imóveis particulares, com um desenho só.
//
//  - Áreas Públicas e Imóveis Públicos, em qualquer altura: praças, parques e áreas verdes (verde) e a esfera de cada área
//    (municipal amarelo, estadual laranja, federal vermelho). Com os dois ligados, a área verde alterna as duas cores.
//  - Imóveis Particulares, lote a lote (as mesmas divisas de Base Cadastral → Lotes), cada item só com os seus lotes:
//    Condomínios (vertical e horizontal, até 5 km), Casas e Comércios (o que sobra, até 3 km) e Vazios Urbanos (até 5 km).
// Dados: data/cadastro/areas_publicas.json.gz e imoveis_lotes.json.gz (scripts/imoveis_lotes.py).
import { CFG } from './config.js';
import { ProvedorCanvas, Quadro, ALTURA } from './mapavetorial.js';
import { CONTORNO } from './banco-desenho.js';
import { consultarOuServidor } from './banco.js';

const R = 6378137, mx = (lon) => (lon * Math.PI / 180) * R, my = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI / 180) / 2)) * R;
export const COR_IMOVEL = { verde: '#00FF00', M: '#FFFF00', E: '#FF6D00', F: '#E00000', V: '#AB47BC', H: '#00BFA5', C: '#4FC3F7', Z: '#000000' };
export const ALTURA_IMOVEL = { condominios: 5000, vazios: 5000, casas: 3000 };

const lerGz = async (nome) => {
  const r = await fetch(`${CFG.dados}cadastro/${nome}`);
  if (!r.ok) throw new Error(`${nome}: ${r.status}`);
  return JSON.parse(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).text());
};
/** Anéis em micrograus (delta) -> metros Web Mercator, com a caixa. */
function emMetros(aneis) {
  let o = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const m = aneis.map((a) => { const r = []; let x = 0, y = 0;
    for (let i = 0; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; const X = mx(x / 1e6), Y = my(y / 1e6); r.push([X, Y]); if (X < o) o = X; if (X > e) e = X; if (Y < s) s = Y; if (Y > n) n = Y; }
    return r; });
  return { m, b: [o, s, e, n] };
}
let _areas = null, _lotes = null;
const lerAreas = () => (_areas ||= lerGz('areas_publicas.json.gz').then((d) => d.areas.map(([oid, verde, esfera, g]) => ({ oid, verde: !!verde, esfera, ...emMetros(g) }))).catch((e) => { _areas = null; throw e; }));
export const lerImoveis = () => (_lotes ||= lerGz('imoveis_lotes.json.gz').then((d) => {
  const classe = new Map();
  for (const [k, seq] of Object.entries(d.lotes)) { let v = 0; for (const x of seq) { v += x; classe.set(v, k); } }
  return { classe, glebas: d.glebas.map(emMetros), uso: d.uso_predios };
}).catch((e) => { _lotes = null; throw e; }));

const toca = (b, ret) => !(b[2] < ret.west || b[0] > ret.east || b[3] < ret.south || b[1] > ret.north);

/** Áreas públicas já escolhidas, cada uma com a sua cor. */
class ProvedorAreas extends ProvedorCanvas {
  constructor(lista, retangulo) { super({ retangulo, nivelMinimo: 9, credito: 'Áreas públicas: Prefeitura de Goiânia' }); this.lista = lista; }
  async requestImage(x, y, nivel) {
    const ret = this._grade.tileXYToNativeRectangle(x, y, nivel), q = new Quadro(ret, this._T), tela = this._tela(), g = tela.getContext('2d');
    g.lineJoin = 'round';
    const porCor = new Map();
    for (const { a, cor } of this.lista) if (toca(a.b, ret)) { if (!porCor.has(cor)) porCor.set(cor, []); porCor.get(cor).push(a); }
    for (const [cor, lista] of porCor) {
      // cadastros sobrepostos (um parque em mais de um registro) não somam cor: pinta cheio à parte e aplica a transparência uma vez
      const t = this._tela(), h = t.getContext('2d'); h.fillStyle = cor;
      for (const a of lista) { h.beginPath(); q.caminho(h, a.m); h.fill('evenodd'); }
      g.globalAlpha = 0.55; g.drawImage(t, 0, 0);
      g.globalAlpha = 1; g.beginPath(); for (const a of lista) q.caminho(g, a.m);
      if (nivel >= 14) { g.strokeStyle = CONTORNO.cor; g.lineWidth = nivel >= 19 ? 1.1 : 0.8; } else { g.strokeStyle = cor; g.lineWidth = 1; }
      g.stroke();
    }
    return Promise.resolve(tela);
  }
}

/** Lotes por classe (V, H, Z e o que sobra, C). `soContorno`: só a linha dos vazios, na camada intermitente. */
class ProvedorImoveis extends ProvedorCanvas {
  constructor(dados, classes, retangulo, soContorno = false) {
    super({ retangulo, nivelMinimo: 9, credito: 'Lotes: Prefeitura de Goiânia' });
    Object.assign(this, { dados, classes: new Set(classes), soContorno });
  }
  async requestImage(x, y, nivel, request) {
    // 1.91.2: com nível mínimo 14 o Cesium pedia a cidade inteira nesse nível (420 blocos) antes de desenhar a tela.
    // Abaixo do 13 o bloco sai vazio; no 13 a tela dobra de tamanho, para a linha ter a mesma espessura do 14.
    if (nivel < 13) return this._tela();
    const ret = this._grade.tileXYToNativeRectangle(x, y, nivel), T = nivel < 14 ? this._T * 2 : this._T, q = new Quadro(ret, T), tela = this._tela(), g = tela.getContext('2d');
    if (T !== this._T) tela.width = tela.height = T;
    const ac = new AbortController(), vigia = setInterval(() => { if (request?.state === window.Cesium.RequestState.CANCELLED) ac.abort(); }, 100);
    let feicoes;
    try {
      const f = (ret.east - ret.west) * 0.02;
      feicoes = (await consultarOuServidor('Feature_Base', 0, { f: 'json', where: '1=1', outFields: 'OBJECTID', geometry: [ret.west - f, ret.south - f, ret.east + f, ret.north + f].join(','),
        geometryType: 'esriGeometryEnvelope', inSR: '3857', outSR: '3857', spatialRel: 'esriSpatialRelIntersects', returnGeometry: 'true', geometryPrecision: '1',
        maxAllowableOffset: String(Math.max(0.15, q.mpp * 0.5)) }, { sinal: ac.signal, nivel })).features || [];
    } catch (e) { if (request && /cancelad|abort/i.test(`${e?.name} ${e?.message}`)) request.state = window.Cesium.RequestState.CANCELLED; throw e; }
    finally { clearInterval(vigia); }
    const por = { V: [], H: [], Z: [], C: [] };
    for (const f of feicoes) { if (!f.geometry?.rings) continue; const k = this.dados.classe.get(f.attributes.OBJECTID) || 'C'; if (this.classes.has(k)) por[k].push(f.geometry.rings); }
    if (this.classes.has('Z')) for (const a of this.dados.glebas) if (toca(a.b, ret)) por.Z.push(a.m); // gleba vazia: o seu próprio contorno
    g.lineJoin = 'round';
    for (const k of ['C', 'H', 'V', 'Z']) {
      if (!por[k].length) continue;
      if (!this.soContorno) { g.fillStyle = COR_IMOVEL[k]; g.globalAlpha = k === 'Z' ? 0.75 : k === 'C' ? 0.35 : 0.5; for (const r of por[k]) { g.beginPath(); q.caminho(g, r); g.fill('evenodd'); } g.globalAlpha = 1; }
      // a mesma linha de Base Cadastral → Lotes: branca no satélite, preta no mapa
      g.beginPath(); for (const r of por[k]) q.caminho(g, r);
      g.strokeStyle = this.soContorno ? '#FFFFFF' : CONTORNO.cor; g.lineWidth = this.soContorno ? 1.8 : nivel >= 19 ? 1.1 : 0.8; g.stroke();
    }
    return tela;
  }
}

export class Imoveis {
  constructor({ globo }) {
    this.globo = globo;
    this.op = { verdes: false, mun: false, est: false, fed: false, condominios: false, casas: false, vazios: false };
    this.camadas = {}; this._assina = {};
  }

  /** Muda o que aparece; cada parte só é refeita quando ela mesma muda. */
  definir(op) { Object.assign(this.op, op); return this.atualizar(); }

  /** Faixa de altura: os lotes entram e saem ao cruzar 5 km e 3 km. */
  classesNaAltura() {
    const h = ALTURA.camera, o = this.op, ve = (k) => o[k] && h <= ALTURA_IMOVEL[k];
    return [...(ve('condominios') ? ['V', 'H'] : []), ...(ve('casas') ? ['C'] : []), ...(ve('vazios') ? ['Z'] : [])];
  }

  async atualizar() {
    const o = this.op, cor = CONTORNO.cor;
    const areas = [o.verdes, o.mun, o.est, o.fed].map((v) => (v ? 1 : 0)).join('');
    const classes = this.classesNaAltura();
    await Promise.all([
      this._refazer('areas', areas === '0000' ? '' : `${areas}|${cor}`, async () => {
        const esf = { M: o.mun, E: o.est, F: o.fed }, fixas = [], a1 = [], a2 = [];
        for (const a of await lerAreas()) {
          const v = o.verdes && a.verde, e = !!esf[a.esfera];
          if (v && e) { a1.push({ a, cor: COR_IMOVEL.verde }); a2.push({ a, cor: COR_IMOVEL[a.esfera] }); }
          else if (v) fixas.push({ a, cor: COR_IMOVEL.verde });
          else if (e) fixas.push({ a, cor: COR_IMOVEL[a.esfera] });
        }
        return { fixas: fixas.length ? [new ProvedorAreas(fixas, this.globo.ret)] : [], alternam: a1.length ? [new ProvedorAreas(a1, this.globo.ret), new ProvedorAreas(a2, this.globo.ret)] : [] };
      }),
      this._refazer('lotes', classes.length ? `${classes.join('')}|${cor}` : '', async () => {
        const d = await lerImoveis();
        return { fixas: [new ProvedorImoveis(d, classes, this.globo.ret)], alternam: classes.includes('Z') ? [new ProvedorImoveis(d, ['Z'], this.globo.ret, true), null] : [] };
      }),
    ]);
  }

  async _refazer(parte, assinatura, montar) {
    if (this._assina[parte] === assinatura) return;
    this._assina[parte] = assinatura;
    let novo = null;
    if (assinatura) { try { novo = await montar(); } catch (e) { console.warn('imóveis', parte, e); this._assina[parte] = null; } }
    if (assinatura && this._assina[parte] !== assinatura) return; // mudou enquanto carregava
    const antes = this.camadas[parte];
    if (antes) for (const c of [...antes.fixas, ...antes.alternam]) if (c) this.globo.removerTema(c);
    this.camadas[parte] = novo && { fixas: novo.fixas.map((p) => this.globo.adicionarTema(p)), alternam: novo.alternam.map((p) => p && this.globo.adicionarTema(p)) };
    this._alternar();
  }

  /** Alternância pela opacidade (o bloco fica carregado; trocar o `show` pediria tudo de novo). A cada segundo aparece uma das duas camadas (ou a linha dos vazios some e volta). */
  _alternar() {
    const partes = Object.values(this.camadas).filter((c) => c?.alternam.length);
    const passo = () => { for (const c of partes) c.alternam.forEach((k, i) => { if (k) k.alpha = i === (this._vez || 0) ? 1 : 0; }); this.globo.cena.requestRender(); };
    clearInterval(this._t); this._t = null;
    if (!partes.length) return;
    passo();
    this._t = setInterval(() => { if (document.hidden) return; this._vez = this._vez ? 0 : 1; passo(); }, 1000);
  }
}
