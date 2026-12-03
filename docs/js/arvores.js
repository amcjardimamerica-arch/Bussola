// Edição das árvores (Meio Ambiente → Vegetação → Árvore), 1.63: na janela da árvore, "Editar dados", "Mudar local" e
// "Excluir ponto". A árvore excluída ou movida deixa de ser desenhada no lugar antigo; a movida aparece no lugar novo.
// Fica guardado no aparelho e, com a gravação liberada, no banco de dados (arvores/edicoes.json).
import { el, aviso } from './util.js';
import { noChao } from './globo.js';
import { ARVORES } from './banco-desenho.js';
import { gravacaoAberta, lerDado, gravarDado } from './gravacao.js';

const Cesium = window.Cesium;
const LOCAL = 'bussola:arvores', ARQ = 'arvores/edicoes.json';
const chave = (x, y) => `${Math.round(x)}|${Math.round(y)}`;
const R = 6378137, lonDe = (x) => (x / R) * 180 / Math.PI, latDe = (y) => (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * 180 / Math.PI;

export class Arvores {
  constructor({ globo, aoMudar }) {
    Object.assign(this, { globo, aoMudar, movendo: null });
    this.ed = { excluidas: [], movidas: [], dados: {} };
    try { Object.assign(this.ed, JSON.parse(localStorage.getItem(LOCAL) || '{}')); } catch { /* */ }
    this.fonte = new Cesium.CustomDataSource('arvores-movidas');
    globo.viewer.dataSources.add(this.fonte);
    this._aplicar();
    if (gravacaoAberta()) lerDado(ARQ).then((d) => { if (d) { this.ed = { excluidas: [], movidas: [], dados: {}, ...d }; this._aplicar(); } }).catch(() => {});
  }

  _aplicar() {
    ARVORES.fora = new Set([...this.ed.excluidas, ...this.ed.movidas.map((m) => m.de)]);
    this.fonte.entities.removeAll();
    for (const m of this.ed.movidas) this.fonte.entities.add({ position: noChao(m.para[0], m.para[1]),
      point: { pixelSize: 11, color: Cesium.Color.fromCssColorString('#2e7d32'), outlineColor: Cesium.Color.WHITE, outlineWidth: 2, disableDepthTestDistance: Number.POSITIVE_INFINITY } });
    this.aoMudar?.();
    this.globo.redesenhar();
  }

  _gravar(msg) {
    try { localStorage.setItem(LOCAL, JSON.stringify(this.ed)); } catch { /* */ }
    this._aplicar();
    if (gravacaoAberta()) gravarDado(ARQ, () => this.ed, msg).then(() => aviso('Alteração da árvore salva no sistema.'), () => aviso('Guardada só neste aparelho.', 'alerta'));
    else aviso('Guardada neste aparelho. Libere a gravação para salvar no sistema.');
  }

  /** Botões no fim da janela de uma árvore; (x, y) = coordenadas do ponto no cadastro (metros do mapa). */
  botoes(x, y) {
    const k = chave(x, y), d = this.ed.dados[k] || {};
    const obs = el('textarea', { class: 'campo', rows: 2, placeholder: 'Dados e observações desta árvore (espécie, porte, estado…)' }, d.obs || '');
    return el('div', {},
      el('label', { class: 'rotulo-faixa bloco' }, el('span', {}, 'Editar dados'), obs),
      el('div', { class: 'linha-botoes centro' },
        el('button', { class: 'botao', onclick: () => { this.ed.dados[k] = { obs: obs.value }; this._gravar('Árvore: dados editados'); } }, 'Salvar dados'),
        el('button', { class: 'botao-texto', onclick: () => { this.movendo = { k }; this.globo.cena.canvas.style.cursor = 'move'; aviso('Clique no mapa no novo local da árvore.'); } }, 'Mudar local'),
        el('button', { class: 'botao-texto', onclick: () => { if (!this.ed.excluidas.includes(k)) this.ed.excluidas.push(k); this._gravar('Árvore excluída'); } }, 'Excluir ponto')));
  }

  /** Conclui a mudança de local com o clique no mapa. */
  aoClicarPonto(ponto) {
    if (!this.movendo || !ponto) return false;
    const { k } = this.movendo; this.movendo = null; this.globo.cena.canvas.style.cursor = '';
    this.ed.movidas = this.ed.movidas.filter((m) => m.de !== k);
    this.ed.movidas.push({ de: k, para: [ponto.lon, ponto.lat] });
    this._gravar('Árvore mudada de local');
    return true;
  }
}
export { lonDe, latDe };
