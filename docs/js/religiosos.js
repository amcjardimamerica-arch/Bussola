// Templos — Cadastro Imobiliário → Imóveis Particulares → Religioso (1.81).
// Cada imóvel religioso do cadastro ganha um ícone de mãos juntas, amarelo, e a delimitação do lote em amarelo. O clique
// abre a ficha com os dados do cadastro e a opção de informar a vertente (Católica, Evangélica, Espírita, Candomblé…)
// e os dados do local. O que for informado fica no aparelho e, com a gravação liberada, no banco (religiosos/edicoes.json).
import { el, aviso, fmtNum, imagemUnica } from './util.js';
import { noChao } from './globo.js';
import { CFG } from './config.js';
import { ProvedorCanvas, Quadro } from './mapavetorial.js';
import { gravacaoAberta, lerDado, gravarDado } from './gravacao.js';

const Cesium = window.Cesium;
export const VERTENTES = ['A classificar', 'Católica', 'Evangélica / Protestante', 'Espírita', 'Candomblé', 'Umbanda', 'Testemunhas de Jeová',
  'Igreja de Jesus Cristo dos Santos dos Últimos Dias', 'Ortodoxa', 'Judaica', 'Islâmica', 'Budista', 'Outra'];
const LOCAL = 'bussola:religiosos', ARQ = 'religiosos/edicoes.json';
const R = 6378137, mx = (lon) => (lon * Math.PI / 180) * R, my = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI / 180) / 2)) * R;

let iconeMaos = null;
/** Mãos juntas em prece, desenho próprio em amarelo (não é o emoji). */
function icone() {
  if (iconeMaos) return iconeMaos;
  const c = document.createElement('canvas'); c.width = c.height = 48; const g = c.getContext('2d');
  g.fillStyle = '#3e2f00'; g.beginPath(); g.arc(24, 24, 22, 0, 7); g.fill();
  const mao = (lado) => {
    g.save(); g.translate(24, 26); g.scale(lado, 1);
    g.beginPath(); g.moveTo(0, -17); g.bezierCurveTo(3, -17, 5, -14, 5, -10); g.lineTo(6, 2); g.bezierCurveTo(9, 4, 11, 7, 10, 11);
    g.lineTo(6, 16); g.lineTo(0, 16); g.closePath();
    g.fillStyle = '#FFD600'; g.fill(); g.lineWidth = 1.6; g.strokeStyle = '#7a5d00'; g.stroke(); g.restore();
  };
  mao(1); mao(-1);
  g.strokeStyle = '#7a5d00'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(24, -0 + 9); g.lineTo(24, 42); g.stroke();
  g.strokeStyle = '#FFD600'; g.lineWidth = 2; g.beginPath(); g.arc(24, 24, 22, 0, 7); g.stroke();
  iconeMaos = c; return c;
}

class ProvedorContorno extends ProvedorCanvas {
  constructor(lista, retangulo) { super({ retangulo, nivelMinimo: 13 }); this.lista = lista; }
  async requestImage(x, y, nivel) {
    const ret = this._grade.tileXYToNativeRectangle(x, y, nivel), T = this._T, q = new Quadro(ret, T), tela = this._tela(), g = tela.getContext('2d');
    g.beginPath();
    for (const t of this.lista) if (!(t.b[2] < ret.west || t.b[0] > ret.east || t.b[3] < ret.south || t.b[1] > ret.north)) q.caminho(g, t.m);
    g.lineJoin = 'round'; g.strokeStyle = '#000000'; g.lineWidth = nivel >= 17 ? 4 : 3; g.stroke();
    g.strokeStyle = '#FFD600'; g.lineWidth = nivel >= 17 ? 2.4 : 1.6; g.stroke();
    return tela;
  }
}

export class Religiosos {
  constructor({ globo, identificar }) {
    Object.assign(this, { globo, identificar, ligado: false });
    this.ed = {}; try { this.ed = JSON.parse(localStorage.getItem(LOCAL) || '{}'); } catch { /* */ }
    this.fonte = new Cesium.CustomDataSource('religiosos'); globo.viewer.dataSources.add(this.fonte);
    if (gravacaoAberta()) lerDado(ARQ).then((d) => { if (d) this.ed = { ...this.ed, ...d }; }).catch(() => {});
  }
  _carregar() {
    return (this._p ||= fetch(`${CFG.dados}cadastro/religiosos.json`).then((r) => r.json()).then((d) => d.itens.map((t) => {
      const m = t.contorno.map((anel) => anel.map(([lon, lat]) => [mx(lon), my(lat)])); const xs = m.flat().map((v) => v[0]), ys = m.flat().map((v) => v[1]);
      return { ...t, m, b: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
    })).catch(() => []));
  }
  async definir(ligado) {
    if (ligado === this.ligado) return;
    this.ligado = ligado;
    this.fonte.entities.removeAll();
    if (this.camada) { this.globo.viewer.imageryLayers.remove(this.camada, true); this.camada = null; }
    if (!ligado) { this.globo.redesenhar(); return; }
    const lista = await this._carregar(); if (!this.ligado) return;
    this.fonte.entities.suspendEvents();
    for (const t of lista) this.fonte.entities.add({ position: noChao(t.lon, t.lat), templo: t,
      billboard: { image: imagemUnica(icone()), width: 22, height: 22, disableDepthTestDistance: Number.POSITIVE_INFINITY, distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 9000) } });
    this.fonte.entities.resumeEvents();
    this.camada = this.globo.viewer.imageryLayers.addImageryProvider(new ProvedorContorno(lista, this.globo.ret));
    this.globo.organizarPilha?.(); this.globo.redesenhar();
  }
  _gravar() {
    try { localStorage.setItem(LOCAL, JSON.stringify(this.ed)); } catch { /* */ }
    if (gravacaoAberta()) gravarDado(ARQ, () => this.ed, 'Templo: cadastro do local').then(() => aviso('Cadastro do templo salvo no sistema.'), () => aviso('Guardado só neste aparelho.', 'alerta'));
    else aviso('Guardado neste aparelho. Libere a gravação para salvar no sistema.');
  }
  aoClicar(pego) {
    const t = pego?.id?.templo; if (!t) return false;
    const e = this.ed[t.id] || {}, id = this.identificar;
    id.abrir({ titulo: e.nome || 'Templo', subtitulo: `Religioso · ${e.vertente || t.vertente}`, ponto: { lon: t.lon, lat: t.lat, alt: NaN } });
    id.corpo.textContent = '';
    id.corpo.append(id.tabela([['Vertente', e.vertente || t.vertente], ['Endereço', t.endereco], ['Complemento', t.complemento], ['Quadra e lote', [t.quadra && `Quadra ${t.quadra}`, t.lote && `Lote ${t.lote}`].filter(Boolean).join(' · ')],
      ['Bairro', t.bairro], ['Área do terreno', t.area_terreno_m2 ? `${fmtNum(Math.round(t.area_terreno_m2))} m²` : ''], ['Área edificada', t.area_edificada_m2 ? `${fmtNum(Math.round(t.area_edificada_m2))} m²` : ''],
      ['Inscrição imobiliária', (t.inscricoes || []).join(', ')]].filter(([, v]) => v != null && String(v).trim() !== '').map(([k, v]) => [k, String(v)])));
    const campo = (rot, k, tipo = 'text') => { const i = el('input', { class: 'campo', type: tipo, value: e[k] || '' }); return [el('label', { class: 'rotulo-faixa bloco' }, el('span', {}, rot), i), () => i.value.trim(), k]; };
    const sel = el('select', { class: 'campo' }, ...VERTENTES.map((v) => el('option', { value: v, selected: (e.vertente || t.vertente) === v }, v)));
    const campos = [campo('Nome do templo', 'nome'), campo('Responsável', 'responsavel'), campo('Telefone', 'telefone', 'tel'), campo('Horários de culto ou missa', 'horarios'), campo('Observações', 'obs')];
    id.corpo.append(el('h4', { class: 'subtitulo' }, 'Cadastro do local'), el('label', { class: 'rotulo-faixa bloco' }, el('span', {}, 'Vertente'), sel), ...campos.map((c) => c[0]),
      el('div', { class: 'linha-botoes centro' }, el('button', { class: 'botao', onclick: () => {
        this.ed[t.id] = { vertente: sel.value, ...Object.fromEntries(campos.map(([, v, k]) => [k, v()])) }; this._gravar(); this.aoClicar(pego);
      } }, 'Salvar cadastro')));
    return true;
  }
}
