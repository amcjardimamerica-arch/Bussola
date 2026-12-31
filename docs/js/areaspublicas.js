// Áreas Públicas e Imóveis Públicos (Cadastro Imobiliário), 1.90 — em qualquer altura.
//
// Itens: praças, parques e áreas verdes (verde) e, pela esfera, municipal (amarelo), estadual (laranja) e federal
// (vermelho). As praças também pertencem a uma esfera: só com a esfera ligada, saem na cor dela; com os dois itens
// ligados, o polígono alterna de forma intermitente entre o verde e a cor da esfera.
// Dados: data/cadastro/areas_publicas_mapa.json.gz (scripts/areas_publicas_esferas.py).
import { CFG } from './config.js';
import { aviso } from './util.js';
import { ProvedorCanvas, Quadro } from './mapavetorial.js';
import { CONTORNO } from './banco-desenho.js';

export const COR_AREA = { v: '#00FF00', M: '#FFFF00', E: '#FF6D00', F: '#E00000' };
const R = 6378137, mx = (lon) => (lon * Math.PI / 180) * R, my = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI / 180) / 2)) * R;
const CEL = 3000; // célula do índice (m)

/** Fase do pisca-pisca: a mesma para todas as camadas intermitentes do sistema. */
export const fasePisca = () => Math.floor(Date.now() / 1000) % 2 === 0;

/** Anéis em micrograus (diferenças) -> Web Mercator, com a caixa. */
export function aneisDeMicro(cod) {
  let o = Infinity, s = Infinity, l = -Infinity, n = -Infinity;
  const m = cod.map((a) => { let x = 0, y = 0; const pts = [];
    for (let i = 0; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; const X = mx(x / 1e6), Y = my(y / 1e6); pts.push([X, Y]);
      if (X < o) o = X; if (X > l) l = X; if (Y < s) s = Y; if (Y > n) n = Y; }
    return pts; });
  return { m, b: [o, s, l, n] };
}

class ProvedorAreas extends ProvedorCanvas {
  /** `cor(classe)`: cor do polígono nesta camada, ou null para não desenhar. */
  constructor(mod, retangulo, cor) {
    super({ retangulo, credito: 'Áreas públicas: Prefeitura de Goiânia (banco local)' });
    this.mod = mod; this.cor = cor;
  }
  requestImage(x, y, nivel) {
    const ret = this._grade.tileXYToNativeRectangle(x, y, nivel), T = this._T, q = new Quadro(ret, T), tela = this._tela(), g = tela.getContext('2d');
    const porCor = new Map(), folga = (ret.east - ret.west) * 0.01;
    for (const a of this.mod.noRetangulo(ret, folga)) { const c = this.cor(a.c); if (c) { if (!porCor.has(c)) porCor.set(c, []); porCor.get(c).push(a); } }
    g.lineJoin = 'round';
    for (const [cor, lista] of porCor) {
      g.beginPath();
      for (const a of lista) {
        const w = q.x(a.b[2]) - q.x(a.b[0]), h = q.y(a.b[1]) - q.y(a.b[3]);
        if (Math.max(w, h) < 3) { const cx = q.x((a.b[0] + a.b[2]) / 2), cy = q.y((a.b[1] + a.b[3]) / 2); g.rect(cx - 1.5, cy - 1.5, 3, 3); continue; } // de longe: um ponto visível
        q.caminho(g, a.m);
      }
      g.globalAlpha = nivel >= 13 ? 0.55 : 0.75; g.fillStyle = cor; g.fill('evenodd'); g.globalAlpha = 1;
      if (nivel >= 13) { g.strokeStyle = CONTORNO.cor; g.lineWidth = nivel >= 19 ? 1.1 : 0.8; g.stroke(); } // o mesmo marcador dos lotes
    }
    return Promise.resolve(tela);
  }
}

export class AreasPublicas {
  constructor({ globo }) { Object.assign(this, { globo, op: {}, camadas: [] }); }

  _carregar() {
    return (this._p ||= fetch(`${CFG.dados}cadastro/areas_publicas_mapa.json.gz`).then(async (r) => {
      if (!r.ok) throw new Error(`erro ${r.status}`);
      const d = JSON.parse(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).text());
      this.grade = new Map();
      this.lista = d.areas.map(([c, id, g]) => {
        const a = { c, id, ...aneisDeMicro(g) };
        for (let i = Math.floor(a.b[0] / CEL); i <= Math.floor(a.b[2] / CEL); i++) for (let j = Math.floor(a.b[1] / CEL); j <= Math.floor(a.b[3] / CEL); j++) {
          const k = `${i}:${j}`; if (!this.grade.has(k)) this.grade.set(k, []); this.grade.get(k).push(a); }
        return a;
      });
    }).catch((e) => { this._p = null; throw e; }));
  }

  noRetangulo(ret, f = 0) {
    const toca = (a) => !(a.b[2] < ret.west - f || a.b[0] > ret.east + f || a.b[3] < ret.south - f || a.b[1] > ret.north + f);
    if (ret.east - ret.west > 12 * CEL) return this.lista.filter(toca);
    const s = new Set();
    for (let i = Math.floor((ret.west - f) / CEL); i <= Math.floor((ret.east + f) / CEL); i++) for (let j = Math.floor((ret.south - f) / CEL); j <= Math.floor((ret.north + f) / CEL); j++)
      for (const a of this.grade.get(`${i}:${j}`) || []) if (toca(a)) s.add(a);
    return [...s];
  }

  /** O polígono desta classe alterna de cor? (praça com o item das praças e a esfera dela ligados) */
  alterna(c) { return c[0] === 'v' && !!this.op.v && !!this.op[c[1]]; }

  /** op: { v, M, E, F } — o que está ligado. */
  async definir(op, forcar = false) {
    const chave = ['v', 'M', 'E', 'F'].map((k) => (op[k] ? k : '-')).join('');
    if (chave === this.chave && !forcar) return;
    this.chave = chave; this.op = op;
    if (chave !== '----') { try { await this._carregar(); } catch (e) { this.chave = null; aviso(`Áreas públicas indisponíveis: ${e.message}`, 'alerta'); return; } }
    if (this.chave === chave) this.redesenhar();
  }

  redesenhar() {
    for (const c of this.camadas) this.globo.removerTema(c);
    this.camadas = []; clearInterval(this._t);
    const op = this.op;
    if (!(op.v || op.M || op.E || op.F) || !this.lista) return;
    const fixa = (c) => (this.alterna(c) ? null : c[0] === 'v' && op.v ? COR_AREA.v : op[c[1]] ? COR_AREA[c[1]] : null);
    const por = (cor) => { const l = this.globo.adicionarTema(new ProvedorAreas(this, this.globo.ret, cor)); this.camadas.push(l); return l; };
    por(fixa);
    if (!op.v || !(op.M || op.E || op.F)) return;
    const verde = por((c) => (this.alterna(c) ? COR_AREA.v : null)), esfera = por((c) => (this.alterna(c) ? COR_AREA[c[1]] : null));
    const passo = () => { const f = fasePisca(); verde.show = f; esfera.show = !f; this.globo.cena.requestRender(); };
    passo();
    this._t = setInterval(() => { if (!document.hidden) passo(); }, 1000);
  }
}
