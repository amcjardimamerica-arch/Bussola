// Edição da sinalização de Vias e Mobilidade (1.62) — a "engrenagem" de cada item:
//  - engrenagem ligada: o próximo clique no mapa inclui uma sinalização daquele tipo e abre, à direita, a janela com
//    os dados do local e as opções (girar, reposicionar, salvar, excluir); clicar de novo na engrenagem sai do modo;
//  - sinalização existente: a janela dela ganha Girar, Reposicionar e Excluir.
// As alterações ficam guardadas no aparelho e, com a gravação liberada, no banco de dados (sinalizacao/edicoes.json).
import { el, aviso, imagemUnica } from './util.js';
import { noChao } from './globo.js';
import { gravacaoAberta, lerDado, gravarDado } from './gravacao.js';

const Cesium = window.Cesium;
const LOCAL = 'bussola:sinalizacao';
const ARQ = 'sinalizacao/edicoes.json';
const chavePonto = (chave, lon, lat) => `${chave}:${lon.toFixed(6)},${lat.toFixed(6)}`;

export class Sinaliza {
  constructor({ globo, identificar, transito, nomes }) {
    Object.assign(this, { globo, identificar, transito, nomes, modo: null, mover: null });
    this.ed = { incluidas: [], excluidas: [], alteradas: {} };
    try { Object.assign(this.ed, JSON.parse(localStorage.getItem(LOCAL) || '{}')); } catch { /* */ }
    this.fonte = new Cesium.CustomDataSource('sinalizacao-incluida');
    globo.viewer.dataSources.add(this.fonte);
    if (gravacaoAberta()) lerDado(ARQ).then((d) => { if (d) { this.ed = { incluidas: [], excluidas: [], alteradas: {}, ...d }; this._desenharIncluidas(); } }).catch(() => {});
    this._desenharIncluidas();
  }

  _gravar(msg) {
    try { localStorage.setItem(LOCAL, JSON.stringify(this.ed)); } catch { /* */ }
    if (gravacaoAberta()) gravarDado(ARQ, () => this.ed, msg || 'Sinalização editada').then(() => aviso('Sinalização salva no sistema.'), () => aviso('Guardada só neste aparelho.', 'alerta'));
    else aviso('Guardada neste aparelho. Libere a gravação para salvar no sistema.');
  }

  /** Liga ou desliga o modo de inclusão de um item (engrenagem). Devolve o novo estado. */
  alternar(chave) {
    this.modo = this.modo === chave ? null : chave;
    this.mover = null;
    // o cursor vira o ícone da sinalização escolhida
    const ic = this.modo ? this._icone(this.modo) : null;
    const url = ic ? (typeof ic === 'string' ? ic : ic.toDataURL?.()) : null;
    this.globo.cena.canvas.style.cursor = this.modo ? (url ? `url(${url}) 24 24, copy` : 'copy') : '';
    return this.modo === chave;
  }

  /** Clique no mapa: inclui a sinalização (modo ligado) ou conclui um reposicionamento. */
  aoClicarPonto(ponto) {
    if (!ponto) return false;
    if (this.mover) {
      const m = this.mover; this.mover = null; this.globo.cena.canvas.style.cursor = this.modo ? 'copy' : '';
      m.ent.position = noChao(ponto.lon, ponto.lat);
      if (m.inc) Object.assign(m.inc, { lon: ponto.lon, lat: ponto.lat });
      else this.ed.alteradas[m.k] = { ...(this.ed.alteradas[m.k] || {}), lon: ponto.lon, lat: ponto.lat };
      this._gravar('Sinalização reposicionada'); this.globo.redesenhar();
      return true;
    }
    if (!this.modo) return false;
    const inc = { id: `n${Date.now()}`, chave: this.modo, lon: ponto.lon, lat: ponto.lat, ang: 0 };
    this.ed.incluidas.push(inc);
    const ent = this._entidade(inc);
    this.abrirIncluida(ent);
    this.globo.redesenhar();
    return true;
  }

  _icone(chave) { return this.transito.iconeDe?.(chave) || null; }

  _entidade(inc) {
    const ent = this.fonte.entities.add({ position: noChao(inc.lon, inc.lat),
      billboard: { image: imagemUnica(this._icone(inc.chave)), scale: 0.6, rotation: -Cesium.Math.toRadians(inc.ang || 0), alignedAxis: Cesium.Cartesian3.UNIT_Z,
        disableDepthTestDistance: Number.POSITIVE_INFINITY },
      point: this._icone(inc.chave) ? undefined : { pixelSize: 12, color: Cesium.Color.YELLOW, outlineColor: Cesium.Color.BLACK, outlineWidth: 2 } });
    ent.sinalIncluida = inc;
    return ent;
  }

  _desenharIncluidas() {
    this.fonte.entities.removeAll();
    for (const inc of this.ed.incluidas) this._entidade(inc);
    this.globo.redesenhar();
  }

  /** Aplica exclusões, mudanças de lugar e de ângulo às sinalizações de uma camada já carregada. */
  aplicar(chave) {
    const fonte = this.transito.fontes?.[chave];
    if (!fonte) return;
    for (const ent of fonte.entities.values) {
      if (!ent.position) continue; // linhas (ciclovias) não têm posição de ponto — dava erro ao ligar a camada (1.69)
      const c = Cesium.Cartographic.fromCartesian(ent.position.getValue(Cesium.JulianDate.now()));
      const k = ent._chaveSinal || (ent._chaveSinal = chavePonto(chave, Cesium.Math.toDegrees(c.longitude), Cesium.Math.toDegrees(c.latitude)));
      if (this.ed.excluidas.includes(k)) ent.show = false;
      const a = this.ed.alteradas[k];
      if (a) { if (a.lon != null) ent.position = noChao(a.lon, a.lat); if (a.ang != null && ent.billboard) { ent.billboard.rotation = -Cesium.Math.toRadians(a.ang); ent.billboard.alignedAxis = Cesium.Cartesian3.UNIT_Z; } }
    }
  }

  /** Botões de edição no fim da janela de uma sinalização (existente ou incluída). */
  _botoes(ent, { inc = null, k = null, chave }) {
    const girar = (g) => {
      const atual = inc ? (inc.ang || 0) : (this.ed.alteradas[k]?.ang || 0), novo = (atual + g + 360) % 360;
      if (inc) inc.ang = novo; else this.ed.alteradas[k] = { ...(this.ed.alteradas[k] || {}), ang: novo };
      if (ent.billboard) { ent.billboard.rotation = -Cesium.Math.toRadians(novo); ent.billboard.alignedAxis = Cesium.Cartesian3.UNIT_Z; }
      this.globo.redesenhar();
    };
    return el('div', { class: 'linha-botoes centro' },
      el('button', { class: 'botao-texto', title: 'Girar 15° para a esquerda', onclick: () => girar(-15) }, '⟲ Girar'),
      el('button', { class: 'botao-texto', title: 'Girar 15° para a direita', onclick: () => girar(15) }, 'Girar ⟳'),
      el('button', { class: 'botao-texto', onclick: () => { this.mover = { ent, inc, k }; this.globo.cena.canvas.style.cursor = 'move'; aviso('Clique no mapa no novo lugar da sinalização.'); } }, 'Reposicionar'),
      el('button', { class: 'botao', onclick: () => this._gravar(`Sinalização: ${this.nomes[chave] || chave}`) }, 'Salvar'),
      el('button', { class: 'botao-texto', onclick: () => {
        if (inc) { this.ed.incluidas = this.ed.incluidas.filter((x) => x !== inc); this.fonte.entities.remove(ent); }
        else { this.ed.excluidas.push(k); ent.show = false; }
        this._gravar('Sinalização excluída'); this.identificar.fechar?.(); this.globo.redesenhar(); } }, 'Excluir marcador'));
  }

  abrirIncluida(ent) {
    const inc = ent.sinalIncluida, id = this.identificar;
    id.abrir({ titulo: this.nomes[inc.chave] || inc.chave, subtitulo: 'Sinalização incluída · Vias e Mobilidade', ponto: { lon: inc.lon, lat: inc.lat, alt: NaN } });
    id.corpo.textContent = '';
    id.corpo.append(id.tabela([['Tipo', this.nomes[inc.chave] || inc.chave], ['Longitude', inc.lon.toFixed(6)], ['Latitude', inc.lat.toFixed(6)], ['Situação', 'Incluída no sistema']]),
      this._botoes(ent, { inc, chave: inc.chave }));
  }

  aoClicar(pego) {
    if (pego?.id?.sinalIncluida) { this.abrirIncluida(pego.id); return true; }
    return false;
  }

  /** Para a janela de uma sinalização existente (transito): devolve os botões de edição. */
  botoesExistente(ent) {
    const chave = ent.transito?.chave; if (!chave) return null;
    const c = Cesium.Cartographic.fromCartesian(ent.position.getValue(Cesium.JulianDate.now()));
    const k = ent._chaveSinal || (ent._chaveSinal = chavePonto(chave, Cesium.Math.toDegrees(c.longitude), Cesium.Math.toDegrees(c.latitude)));
    return this._botoes(ent, { k, chave });
  }
}
