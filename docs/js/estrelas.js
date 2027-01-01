// Estrela dos lotes com associado (1.101): marca feita no painel do lote, pelo botão "Associado".
//
// O brilho é animação de CSS sobre o mapa, não desenho do globo: piscar não obriga o mapa a se redesenhar. A posição só é
// recalculada quando a câmera anda. Quem é associado vem do cadastro da conta (cadastrolote.js), nunca de arquivo do site.
import { el } from './util.js';
import { icone } from './painellote.js';

const R = 6378137;
const LONGE = 12000; // m de altura da câmera: acima disso a estrela some

export class Estrelas {
  constructor({ globo }) {
    Object.assign(this, { globo, itens: [], ligado: false, bairros: [], vistos: new Set(), nos: new Map() });
    this.caixa = el('div', { id: 'estrelas', 'aria-hidden': 'true' });
    document.querySelector('#globo')?.append(this.caixa);
    globo.aoMudarRelevo(() => this._posicoes());
    globo.cena.postRender.addEventListener(() => this._projetar());
  }

  /** Lotes com associado: [{ chave, l }]. */
  definir(itens) {
    const novo = itens.map((i) => i.chave).join(';');
    if (novo === this._quais) return;
    this._quais = novo; this.itens = itens; this._posicoes();
  }

  /** Com a Associação ligada aparecem todas; desligada, nenhuma (o mapa abre limpo). */
  mostrar(ligado, bairros) {
    if (this.ligado && !ligado) this.vistos.clear();
    this.ligado = !!ligado; this.bairros = bairros || []; this._montar();
  }

  /** Lote aberto no painel: a estrela dele aparece mesmo com a Associação desligada. */
  ver(chave) { if (!this.vistos.has(chave)) { this.vistos.add(chave); this._montar(); } }

  async _posicoes() {
    const vez = (this._vez = (this._vez || 0) + 1), itens = this.itens;
    const graus = itens.map(({ l }) => [Cesium.Math.toDegrees(l.centro[0] / R), Cesium.Math.toDegrees(2 * Math.atan(Math.exp(l.centro[1] / R)) - Math.PI / 2)]);
    const alts = await this.globo.altitudes(graus).catch(() => []);
    if (vez !== this._vez) return;
    const exagero = this.globo.cena.verticalExaggeration || 1;
    itens.forEach((i, k) => { i.pos = Cesium.Cartesian3.fromDegrees(graus[k][0], graus[k][1], ((alts[k] || 0) + 2) * exagero); });
    this._montar();
  }

  _montar() {
    const visiveis = this.itens.filter((i) => i.pos && (this.vistos.has(i.chave) || (this.ligado && this.bairros[i.l.b] !== false)));
    const ficam = new Set(visiveis.map((i) => i.chave));
    for (const [k, n] of this.nos) if (!ficam.has(k)) { n.no.remove(); this.nos.delete(k); }
    for (const i of visiveis) {
      if (!this.nos.has(i.chave)) { const no = el('i', { class: 'estrela', hidden: true }, icone('estrela', '')); this.nos.set(i.chave, { no }); this.caixa.append(no); }
      this.nos.get(i.chave).pos = i.pos;
    }
    this._vista = null; this.globo.cena.requestRender();
  }

  _projetar() {
    if (!this.nos.size) return;
    const { cena } = this.globo, cam = cena.camera, tela = cena.canvas, L = tela.clientWidth, A = tela.clientHeight;
    const vista = `${cam.position.x.toFixed(1)},${cam.position.y.toFixed(1)},${cam.position.z.toFixed(1)},${cam.heading.toFixed(4)},${cam.pitch.toFixed(4)},${cam.roll.toFixed(4)},${L},${A}`;
    if (vista === this._vista) return;
    this._vista = vista;
    for (const { no, pos } of this.nos.values()) {
      const dist = Cesium.Cartesian3.distance(cam.positionWC, pos), p = dist < LONGE ? Cesium.SceneTransforms.worldToWindowCoordinates(cena, pos) : null;
      const some = !p || p.x < -40 || p.y < -40 || p.x > L + 40 || p.y > A + 40;
      if (no.hidden !== some) no.hidden = some;
      if (!some) no.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) scale(${Math.min(1, Math.max(0.32, 700 / dist)).toFixed(3)})`;
    }
  }
}
