// Imóveis Particulares (Cadastro Imobiliário), 1.90: só os lotes do item escolhido, um a um, com a mesma linha dos Lotes
// da Base Cadastral (branca no satélite, preta no mapa). Nada é desenhado para o lote vizinho que não é do item.
//   - Condomínios (até 5 km): horizontais numa cor, verticais em outra; os prédios em 3D ficam em edificios.js;
//   - Casas e Comércios (até 3 km): o que não é condomínio, vazio, público nem religioso;
//   - Vazios Urbanos (até 5 km): preto, com o contorno branco intermitente.
// A classe de cada lote vem de data/cadastro/lotes_classes.bin.gz: um byte por OBJECTID (scripts/lotes_classes.py).
import { CFG } from './config.js';
import { aviso } from './util.js';
import { ProvedorCanvas, Quadro, ALTURA } from './mapavetorial.js';
import { CONTORNO, feicoesDoBanco, tracar } from './banco-desenho.js';
import { fasePisca } from './areaspublicas.js';

const Cesium = window.Cesium;
export const CLASSE = { casa: 1, vazio: 2, horizontal: 4, verticalResidencial: 8, verticalComercial: 16, religioso: 32, publico: 64 };
export const COR_LOTE = { casa: 'rgba(255,152,0,.42)', vazio: 'rgba(0,0,0,.75)', horizontal: 'rgba(0,191,165,.55)', vertical: 'rgba(171,71,188,.55)' };
export const LIMITE_PARTICULARES = { casas: 3000, condominios: 5000, vazios: 5000 };
const VERTICAL = CLASSE.verticalResidencial | CLASSE.verticalComercial;
const R = 6378137, mx = (lon) => (lon * Math.PI / 180) * R, my = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI / 180) / 2)) * R;

class ProvedorClasses extends ProvedorCanvas {
  constructor(mod, retangulo, { pisca = false } = {}) {
    super({ retangulo, credito: 'Lotes: Prefeitura de Goiânia (banco local)', nivelMinimo: 9 }); // abaixo do 13, bloco vazio: com o mínimo alto o globo pediria centenas de blocos de uma vez
    this.mod = mod; this.pisca = pisca; this.ver = { ...mod.visivel }; this.filtro = mod.filtroPredios?.() || null;
  }
  /** Cor do lote pelo item ligado; o vazio vence (terreno sem construção dentro de um condomínio também é vazio). */
  cor(c) {
    const v = this.ver;
    if (v.vazios && c & CLASSE.vazio) return COR_LOTE.vazio;
    if (this.pisca) return null;
    if (v.condominios && c & VERTICAL) return COR_LOTE.vertical;
    if (v.condominios && c & CLASSE.horizontal && !this.filtro) return COR_LOTE.horizontal;
    if (v.casas && c & CLASSE.casa) return COR_LOTE.casa;
    return null;
  }
  /** Traçado dos lotes do bloco por cor; o preenchimento e o contorno intermitente usam o mesmo, lido uma vez só. */
  _bloco(x, y, nivel, sinal) {
    const memo = this.mod.blocos, chave = `${nivel}/${x}/${y}`;
    if (this.pisca && memo.has(chave)) return memo.get(chave).then((m) => new Map([...m].filter(([cor]) => cor === COR_LOTE.vazio)));
    const p = this._ler(x, y, nivel, sinal);
    if (!this.pisca) { memo.set(chave, p); p.catch(() => memo.delete(chave)); if (memo.size > 150) memo.delete(memo.keys().next().value); }
    return p;
  }
  async _ler(x, y, nivel, sinal) {
    const T = this._T, classes = this.mod.classes;
    const m = this._grade.tileXYToNativeRectangle(x, y, nivel), r = this._grade.tileXYToRectangle(x, y, nivel), grau = 180 / Math.PI, f = (r.east - r.west) * grau * 0.02;
    const caixa = [r.west * grau - f, r.south * grau - f, r.east * grau + f, r.north * grau + f];
    const d = await feicoesDoBanco('Feature_Base', 0, caixa, ['OBJECTID'], { sinal, nivel });
    if (!d?.n) return new Map();
    const q = new Quadro(m, T), fx = (lon) => q.x(mx(lon)), fy = (lat) => q.y(my(lat));
    const predios = this.filtro?.filter((p) => p[0] >= caixa[0] && p[0] <= caixa[2] && p[1] >= caixa[1] && p[1] <= caixa[3]);
    const porCor = new Map(), vistos = new Set(), { xy, partes, inicio, caixas: cx } = d;
    for (let i = 0; i < d.n; i++) {
      const id = Number(d.valores[i][0]), c = classes[id] || 0, cor = c && !vistos.has(id) ? this.cor(c) : null;
      if (!cor) continue;
      const [e0, e1, e2, e3] = cx.subarray ? cx.subarray(i * 4, i * 4 + 4) : cx.slice(i * 4, i * 4 + 4);
      if (e2 < caixa[0] || e0 > caixa[2] || e3 < caixa[1] || e1 > caixa[3]) continue;
      // barra de pavimentos: só os lotes dos prédios que passam no filtro
      if (predios && cor === COR_LOTE.vertical && !predios.some((p) => p[0] >= e0 && p[0] <= e2 && p[1] >= e1 && p[1] <= e3)) continue;
      vistos.add(id);
      let cam = porCor.get(cor); if (!cam) porCor.set(cor, (cam = new Path2D()));
      for (let k = inicio[i]; k < inicio[i + 1]; k++) { tracar(cam, xy, k === 0 ? 0 : partes[k - 1], partes[k], fx, fy, T); cam.closePath(); }
    }
    return porCor;
  }
  async requestImage(x, y, nivel, request) {
    if (nivel < 13) return this._tela();
    const ac = new AbortController(), vigia = setInterval(() => { if (request?.state === Cesium.RequestState.CANCELLED) ac.abort(); }, 100);
    try {
      const T = this._T, tela = this._tela(), porCor = await this._bloco(x, y, nivel, ac.signal);
      if (!porCor.size) return tela;
      const g = tela.getContext('2d');
      g.lineJoin = 'round';
      for (const [cor, cam] of porCor) {
        if (this.pisca) { g.strokeStyle = '#FFFFFF'; g.lineWidth = 1.8; g.stroke(cam); continue; }
        g.fillStyle = cor; g.fill(cam, 'evenodd');
        g.strokeStyle = CONTORNO.cor; g.lineWidth = nivel >= 19 ? 1.1 : 0.8; g.stroke(cam);
      }
      return tela;
    } catch (e) {
      if (ac.signal.aborted || e?.name === 'Cancelado') { if (request) request.state = Cesium.RequestState.CANCELLED; throw e; }
      console.warn('lotes por classe', e); return this._tela();
    } finally { clearInterval(vigia); }
  }
}

export class Particulares {
  constructor({ globo }) { Object.assign(this, { globo, op: {}, visivel: {}, chave: '', camadas: [], blocos: new Map() }); }

  _carregar() {
    return (this._p ||= fetch(`${CFG.dados}cadastro/lotes_classes.bin.gz`).then(async (r) => {
      if (!r.ok) throw new Error(`erro ${r.status}`);
      this.classes = new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    }).catch((e) => { this._p = null; throw e; }));
  }

  /** op: { condominios, casas, vazios } */
  definir(op) { this.op = op; return this.conferirAltura(); }

  /** Chamado também quando a câmera muda de altura: só refaz quando algum item entra ou sai da sua faixa. */
  async conferirAltura(forcar = false) {
    const h = ALTURA.camera, v = {};
    for (const k of ['condominios', 'casas', 'vazios']) v[k] = !!this.op[k] && h <= LIMITE_PARTICULARES[k];
    const chave = Object.entries(v).filter(([, x]) => x).map(([k]) => k).join('+');
    if (chave === this.chave && !forcar) return;
    this.chave = chave; this.visivel = v;
    if (chave) { try { await this._carregar(); } catch (e) { this.chave = ''; aviso(`Lotes por classe indisponíveis: ${e.message}`, 'alerta'); return; } }
    if (this.chave === chave) this.redesenhar();
  }

  redesenhar() {
    for (const c of this.camadas) this.globo.removerTema(c);
    this.camadas = []; this.blocos.clear(); clearInterval(this._t);
    if (!this.chave) return;
    this.camadas.push(this.globo.adicionarTema(new ProvedorClasses(this, this.globo.ret)));
    if (!this.visivel.vazios) return;
    const pisca = this.globo.adicionarTema(new ProvedorClasses(this, this.globo.ret, { pisca: true })); this.camadas.push(pisca);
    this._t = setInterval(() => { if (!document.hidden) { pisca.show = fasePisca(); this.globo.cena.requestRender(); } }, 1000);
  }
}
