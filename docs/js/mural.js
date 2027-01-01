// Mural de mapas: o painel da Associação (1.99). Cada finalidade é uma ficha com um pequeno mapa do bairro que mostra
// só os lotes dela; a ficha escolhida abre grande, com os tipos e os filtros por segmento, especialidade e religião.
//
// O estado (bairros, finalidades ocultas, camadas, cor que pisca) é o do Levantamento; aqui ficam só o desenho do
// painel e a situação da tela. Segmentos por lote: data/associacao/segmentos.json (scripts/segmentos_associacao.py).
import { CFG } from './config.js';
import { el, aviso, fmtNum, pedirJSON } from './util.js';
import { relatorioCSV, relatorioImpressao } from './manutencao.js';

const NS = 'http://www.w3.org/2000/svg';
const IC = {
  certo: 'M5 12.5l4.5 4.5L19 7.5', seta: 'M15 6l-6 6 6 6', abre: 'M9 6l6 6-6 6', xis: 'M6 6l12 12M18 6L6 18',
  pisca: 'M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5',
  ruas: 'M8 3L5 21M16 3l3 18M12 4v3M12 11v3M12 18v3', imoveis: 'M3 9l9-5 9 5M5 9v9M10 9v9M14 9v9M19 9v9M3 21h18',
  verdes: 'M12 22v-7M12 3a5 5 0 0 0-4.5 7A4 4 0 0 0 9 17h6a4 4 0 0 0 1.5-7A5 5 0 0 0 12 3z', bocas: 'M4 6h16v12H4zM8 6v12M12 6v12M16 6v12',
  postes: 'M7 22V4h9M16 4l3 4h-6zM4 22h6', edificacoes: 'M5 21V7l7-4 7 4v14zM9 10h2M13 10h2M9 14h2M13 14h2M10 21v-3h4v3',
  escolas: 'M3 9l9-4 9 4-9 4zM7 11v5c3 2 7 2 10 0v-5', regioes: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14', cadastro: 'M6 3h12v18H6zM9 8h6M9 12h6M9 16h3',
};
function icone(nome, t = 18) {
  const s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: t, height: t, class: 'mu-ic', 'aria-hidden': 'true' })) s.setAttribute(k, v);
  p.setAttribute('d', IC[nome]); s.append(p); return s;
}

/** Fichas do mural, na ordem. Finalidade nova nos dados entra sozinha no fim. */
const GRUPOS = [
  ['Comercial', /^(Comercial|Condomínio comercial)$/], ['Residencial', /^(Residencial|Condomínio residencial|Condomínio horizontal.*)$/],
  ['Misto', /^(Misto|Condomínio misto)$/], ['Público', /^Institucional/], ['Religioso', /^Religioso$/],
  ['Lote vago', /^Lote vago$/], ['Abandonado', /abandonad/i], ['Não identificado', /^Não identificado$/],
];
const COMERCIO = ['Comercial', 'Misto'];
const escura = (hex) => { const n = parseInt(hex.slice(1), 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 40; };

export class Mural {
  constructor(lv) {
    Object.assign(this, { lv, grande: 'Comercial', vista: 'mural', segAberto: null, tags: new Set(), desenhos: new Map() });
  }

  // ------------------------------------------------------------------ esqueleto
  montar() {
    const lv = this.lv;
    lv.estado = el('p', { class: 'nota mu-estado', role: 'status' });
    lv.campo = el('input', { class: 'campo', type: 'search', id: 'lv-busca', autocomplete: 'off', spellcheck: 'false',
      placeholder: 'Lote, comércio ou rua', 'aria-label': 'Buscar lote, comércio ou rua',
      oninput: () => { clearTimeout(lv._t); lv._t = setTimeout(() => lv._buscar(), 200); } });
    lv.resultados = el('ul', { class: 'lv-resultados', 'aria-label': 'Resultados no levantamento' });
    lv.caixaManut = el('p', { class: 'nota' });
    this.bairros = el('div', { class: 'mu-bairros', role: 'group', 'aria-label': 'Bairros' });
    this.corpo = el('div', { class: 'mu-corpo' });
    this.total = el('strong', { id: 'mu-total' }, '0');
    this.caixaLotes = el('input', { type: 'checkbox', id: 'lv-lotes', 'aria-label': 'Mostrar os lotes por finalidade', checked: !!lv.opcoes.lotes,
      onchange: (e) => { lv.opcoes.lotes = e.target.checked; this.aplicar(); } });
    this.btCadastro = el('button', { type: 'button', class: 'mu-cadastro', 'aria-pressed': 'false', onclick: () => this.ir(this.vista === 'cadastro' ? 'mural' : 'cadastro') }, icone('cadastro'), 'Cadastro');
    this.rol = el('div', { class: 'mu-rol' }, lv.estado, lv.resultados, this.corpo);
    lv.raiz.classList.add('mural');
    lv.raiz.append(this.bairros, this.rol,
      el('div', { class: 'mu-pe' }, el('div', { class: 'mu-busca' }, lv.campo, this.btCadastro),
        el('div', { class: 'mu-total' }, el('label', { class: 'interruptor' }, this.caixaLotes, el('span', {})), el('span', { class: 'mu-cresce' }, this.total, ' lotes no mapa'),
          el('button', { type: 'button', onclick: () => this.todos(true) }, 'Todos'), el('button', { type: 'button', onclick: () => this.todos(false) }, 'Nenhum'))));
  }

  /** Dados do levantamento prontos: monta os bairros e as fichas e busca os segmentos do comércio. */
  preparar() {
    const lv = this.lv;
    lv.estado.textContent = '';
    this._pontos();
    this._base();
    this.atualizar();
    if (!this._seg) {
      this._seg = pedirJSON(`${CFG.dados}associacao/segmentos.json`, { tempo: 60000 }).then((s) => {
        this.seg = s;
        for (const l of lv.dados.lotes) l.tags = s.lotes[`${l.b}|${l.q}|${l.l}`] || null;
        this.atualizar();
      }).catch((e) => { this._seg = null; aviso(`Segmentos do comércio indisponíveis: ${e.message}`, 'alerta'); });
    }
    lv.regioes?.carregar?.().then(() => this.atualizar()).catch(() => {});
  }

  ir(vista) { this.vista = vista; this.lv.campo.value = ''; this.lv._buscar(); this.rol.scrollTop = 0; this.atualizar(); }

  /** Grava, redesenha o mapa e o painel. */
  aplicar() { this.lv._gravar(); this.atualizar(); this.lv.redesenhar(); }

  // --------------------------------------------------------------------- estado
  get grupos() {
    const resto = [...this.lv.dados.finalidades], r = [];
    for (const [nome, re] of GRUPOS) {
      const itens = resto.filter((f) => re.test(f.nome));
      if (itens.length) r.push({ nome, itens });
      for (const f of itens) resto.splice(resto.indexOf(f), 1);
    }
    for (const f of resto) r.push({ nome: f.nome, itens: [f] });
    for (const g of r) { g.itens.sort((a, b) => b.n - a.n); g.cor = (g.itens.find((f) => f.nome === g.nome) || g.itens[0]).cor; }
    return r;
  }

  grupoDe(finalidade) { return (this._grupoDe ||= new Map(this.grupos.flatMap((g) => g.itens.map((f) => [f.nome, g.nome])))).get(finalidade); }

  /** Etiquetas que valem para o lote: comércio só em Comercial e Misto, religião só em Religioso. */
  _tagsDe(l) {
    if (!l.tags || !this.seg) return [];
    const g = this.grupoDe(l.f), rel = (t) => this.seg.especialidades[t][0] >= this.seg.comerciais;
    return COMERCIO.includes(g) ? l.tags.filter((t) => !rel(t)) : g === 'Religioso' ? l.tags.filter(rel) : [];
  }

  /** Lote passa pelos segmentos, especialidades e religiões escolhidos (sem nenhum, todos passam). */
  passa(l) { return !this.tags.size || this._tagsDe(l).some((t) => this.tags.has(`e${t}`) || this.tags.has(`s${this.seg.especialidades[t][0]}`)); }

  get assinatura() { return [...this.tags].sort().join(','); }

  contar() {
    const versao = `${this.lv._versaoLotes || 0}|${this.lv.opcoes.bairros.join()}|${this.assinatura}|${!!this.seg}`;
    if (this._conta?.versao === versao) return this._conta;
    this._grupoDe = null;
    const c = { versao, fin: {}, bairro: {}, seg: {}, esp: {} }, op = this.lv.opcoes;
    for (const l of this.lv.dados.lotes) {
      if (op.bairros[l.b] === false) continue;
      const tags = this._tagsDe(l);
      for (const t of tags) c.esp[t] = (c.esp[t] || 0) + 1;
      if (this.seg) for (const s of new Set(tags.map((t) => this.seg.especialidades[t][0]))) c.seg[s] = (c.seg[s] || 0) + 1;
      if (!this.passa(l)) continue;
      c.fin[l.f] = (c.fin[l.f] || 0) + 1;
      const b = `${this.grupoDe(l.f)}|${l.b}`; c.bairro[b] = (c.bairro[b] || 0) + 1;
    }
    return (this._conta = c);
  }

  todos(sim) {
    const lv = this.lv;
    this.tags.clear();
    for (const f of lv.dados?.finalidades || []) (sim ? lv.ocultas.delete(f.nome) : lv.ocultas.add(f.nome));
    if (sim) lv.opcoes.lotes = true;
    this.aplicar();
  }

  /** Marcar uma ficha ou um tipo liga também o que está acima (os lotes no mapa); nunca o contrário. */
  mostrar(nomes, sim) {
    for (const n of nomes) (sim ? this.lv.ocultas.delete(n) : this.lv.ocultas.add(n));
    if (sim) this.lv.opcoes.lotes = true;
    this.aplicar();
  }

  _so(nomes) { const o = this.lv.ocultas; return this.lv.opcoes.lotes && this.lv.dados.finalidades.every((f) => o.has(f.nome) !== nomes.includes(f.nome)); }
  isolar(nomes) {
    const volta = this._so(nomes);
    for (const f of this.lv.dados.finalidades) (volta || nomes.includes(f.nome) ? this.lv.ocultas.delete(f.nome) : this.lv.ocultas.add(f.nome));
    this.lv.opcoes.lotes = true;
    this.aplicar();
  }

  piscar(nomes) {
    const p = this.lv.piscam, sim = !nomes.every((n) => p.has(n));
    for (const n of nomes) (sim ? p.add(n) : p.delete(n));
    this.aplicar();
  }

  marcarTag(id) {
    const sim = !this.tags.has(id), s = +id.slice(1), seg = id[0] === 's' ? s : this.seg.especialidades[s][0];
    if (sim) {
      // o segmento inteiro substitui as especialidades dele, e a especialidade substitui o segmento inteiro
      if (id[0] === 's') for (const t of [...this.tags]) { if (t[0] === 'e' && this.seg.especialidades[+t.slice(1)][0] === s) this.tags.delete(t); }
      else this.tags.delete(`s${seg}`);
      this.tags.add(id);
      const alvo = seg < this.seg.comerciais ? COMERCIO : ['Religioso'];
      for (const g of this.grupos) if (alvo.includes(g.nome) && g.itens.every((f) => this.lv.ocultas.has(f.nome))) for (const f of g.itens) this.lv.ocultas.delete(f.nome);
      this.lv.opcoes.lotes = true;
    } else this.tags.delete(id);
    this.aplicar();
  }
  nomeTag(id) { const n = +id.slice(1); if (id[0] === 's') return this.seg.segmentos[n]; const [s, e] = this.seg.especialidades[n], p = this.seg.segmentos[s]; return p === e ? e : `${p} › ${e}`; }

  // ------------------------------------------------------------- mapas pequenos
  /** Contornos dos lotes e dos bairros em coordenadas de 0 a 1 pela altura do conjunto. */
  _pontos() {
    const d = this.lv.dados, L = d.lotes;
    let o = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (const { ext: x } of L) { o = Math.min(o, x[0]); s = Math.min(s, x[1]); e = Math.max(e, x[2]); n = Math.max(n, x[3]); }
    this.caixa = { o, n, w: e - o, h: n - s };
  }

  _mercator([lo, la]) { const R = 6378137; return [lo * (Math.PI / 180) * R, Math.log(Math.tan(Math.PI / 4 + (la * Math.PI) / 360)) * R]; }

  /** Silhueta dos dois bairros, em Path2D, na escala pedida. */
  _base() { this._limites = this.lv.dados.limites.map((lim) => lim.aneisLL.map((a) => a.map((p) => this._mercator(p)))); }

  _tela(w, h, classe) {
    const k = Math.min(2, window.devicePixelRatio || 1), c = el('canvas', { class: classe, 'aria-hidden': 'true', width: Math.round(w * k), height: Math.round(h * k) });
    c.style.width = `${w}px`; c.style.height = `${h}px`;
    const g = c.getContext('2d'); g.scale(k, k);
    return [c, g];
  }

  _tracar(g, aneis, { o, n }, z, m) {
    for (const a of aneis) { a.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](m + (x - o) * z, m + (n - y) * z)); g.closePath(); }
  }

  silhueta(i, ligado) {
    const pts = this._limites[i].flat(), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), h = 30;
    const cx = { o: Math.min(...xs), n: Math.max(...ys) }, z = (h - 2) / (cx.n - Math.min(...ys));
    const [c, g] = this._tela(Math.ceil((Math.max(...xs) - cx.o) * z) + 2, h, '');
    g.fillStyle = ligado ? '#ffd54a' : '#6d757e'; g.beginPath(); this._tracar(g, this._limites[i], cx, z, 1); g.fill('evenodd');
    return c;
  }

  /** Mapa da ficha: o bairro em cinza e só os lotes da finalidade. Guardado até os lotes, o bairro ou o filtro mudarem. */
  mapa(grupo, h) {
    const chave = `${grupo.nome}|${h}`, sinal = `${this.lv._versaoLotes || 0}|${this.lv.opcoes.bairros.join()}|${this.assinatura}|${grupo.itens.map((f) => f.cor).join()}`;
    const ja = this.desenhos.get(chave);
    if (ja?.sinal === sinal) return ja.tela;
    const z = (h - 4) / this.caixa.h, [c, g] = this._tela(Math.ceil(this.caixa.w * z) + 4, h, 'mu-mapa');
    g.lineJoin = 'round';
    this._limites.forEach((aneis, i) => {
      g.beginPath(); this._tracar(g, aneis, this.caixa, z, 2);
      g.fillStyle = this.lv.opcoes.bairros[i] === false ? '#23282d' : '#333a41'; g.fill('evenodd');
      g.strokeStyle = '#59626c'; g.lineWidth = 0.6; g.stroke();
    });
    const cores = new Map(grupo.itens.map((f) => [f.nome, f.cor])), porCor = new Map();
    for (const l of this.lv.dados.lotes) if (cores.has(l.f) && this.lv.opcoes.bairros[l.b] !== false && this.passa(l)) { if (!porCor.has(l.f)) porCor.set(l.f, []); porCor.get(l.f).push(l); }
    for (const [f, lotes] of porCor) {
      const cor = cores.get(f);
      g.beginPath(); for (const l of lotes) this._tracar(g, l.m, this.caixa, z, 2);
      g.fillStyle = cor; g.fill();
      // poucos lotes somem num mapa deste tamanho: o contorno engrossa conforme a quantidade
      g.strokeStyle = escura(cor) ? '#ffffff' : cor; g.lineWidth = lotes.length > 1500 ? 0.15 : lotes.length > 400 ? 0.5 : 1.1; g.stroke();
    }
    this.desenhos.set(chave, { sinal, tela: c });
    return c;
  }

  // -------------------------------------------------------------------- desenho
  /** Refaz o conteúdo sem perder a rolagem nem o botão em foco. */
  atualizar() {
    const lv = this.lv;
    if (!lv.dados || !this.corpo || !this._limites) return;
    const foco = document.activeElement?.closest?.('.mural') ? document.activeElement.dataset.k : null, rolagem = this.rol.scrollTop;
    const c = this.contar();
    this.caixaLotes.checked = !!lv.opcoes.lotes;
    this.total.textContent = fmtNum(lv.opcoes.lotes ? lv.dados.finalidades.reduce((t, f) => t + (lv.ocultas.has(f.nome) ? 0 : c.fin[f.nome] || 0), 0) : 0);
    this.btCadastro.setAttribute('aria-pressed', String(this.vista === 'cadastro'));
    this.bairros.textContent = '';
    lv.dados.limites.forEach((lim, i) => {
      const on = lv.opcoes.bairros[i] !== false;
      this.bairros.append(el('button', { type: 'button', 'data-k': `b${i}`, 'aria-pressed': String(on), onclick: () => { lv.opcoes.bairros[i] = !on; this.aplicar(); } },
        this.silhueta(i, on), el('span', {}, el('strong', {}, lv.dados.bairros[i] || lim.nome), el('small', {}, `${fmtNum(lim.lotes)} lotes`))));
    });
    const novo = this[`_${this.vista}`]();
    this.corpo.textContent = '';
    this.corpo.append(...novo.filter(Boolean));
    this.rol.scrollTop = rolagem;
    if (foco) lv.raiz.querySelector(`[data-k="${CSS.escape(foco)}"]`)?.focus({ preventScroll: true });
  }

  _marca(nome, itens, k) {
    const nomes = itens.map((f) => f.nome), vistos = nomes.filter((n) => !this.lv.ocultas.has(n)).length, cor = itens.find((f) => f.nome === nome)?.cor || itens[0].cor;
    const cx = el('input', { type: 'checkbox', class: `mu-marca${escura(cor) ? ' escura' : ''}`, style: `--c:${cor}`, 'data-k': k, 'aria-label': `Mostrar ${nome} no mapa`, checked: vistos === nomes.length,
      onchange: (e) => this.mostrar(nomes, e.target.checked) });
    cx.indeterminate = vistos > 0 && vistos < nomes.length;
    return cx;
  }

  _acoes(nome, itens, k) {
    const nomes = itens.map((f) => f.nome);
    return [el('button', { type: 'button', class: 'mu-so', 'data-k': `${k}:so`, 'aria-pressed': String(!!this._so(nomes)), 'aria-label': `Mostrar só ${nome}`, title: `Mostrar só ${nome}`, onclick: () => this.isolar(nomes) }, 'Só'),
      el('button', { type: 'button', class: 'mu-pisca', 'data-k': `${k}:pisca`, 'aria-pressed': String(nomes.every((n) => this.lv.piscam.has(n))), 'aria-label': `Piscar ${nome}`, title: 'Piscar a cor no mapa', onclick: () => this.piscar(nomes) }, icone('pisca', 17))];
  }

  _mural() {
    const c = this.contar(), gs = this.grupos, n = (g) => g.itens.reduce((t, f) => t + (c.fin[f.nome] || 0), 0);
    const apagada = (g) => (!this.lv.opcoes.lotes || g.itens.every((f) => this.lv.ocultas.has(f.nome)) ? ' apagada' : '');
    const etiquetas = this.tags.size ? el('div', { class: 'mu-tags' }, [...this.tags].map((t) => el('button', { type: 'button', 'aria-label': `Tirar ${this.nomeTag(t)}`, onclick: () => this.marcarTag(t) }, this.nomeTag(t), icone('xis', 14))),
      el('button', { type: 'button', class: 'limpar', onclick: () => { this.tags.clear(); this.aplicar(); } }, 'Limpar')) : null;
    const big = gs.find((g) => g.nome === this.grande) || gs[0];
    const d = this.lv.dados;
    const grande = el('section', { class: `mu-ficha mu-grande${apagada(big)}`, 'data-ficha': big.nome },
      el('div', { class: 'mu-esq' }, this.mapa(big, matchMedia('(max-width: 760px)').matches ? 130 : 200),
        d.bairros.map((b, i) => (this.lv.opcoes.bairros[i] === false ? null : el('p', {}, b, el('b', {}, fmtNum(c.bairro[`${big.nome}|${i}`] || 0)))))),
      el('div', { class: 'mu-dir' }, el('div', { class: 'mu-linha' }, el('h3', {}, big.nome), this._acoes(big.nome, big.itens, `g:${big.nome}`), this._marca(big.nome, big.itens, `g:${big.nome}`)),
        el('strong', { class: 'mu-n' }, fmtNum(n(big))), COMERCIO.includes(big.nome) ? this._segmentos(0) : big.nome === 'Religioso' ? this._segmentos(1) : null),
      big.itens.length > 1 ? el('ul', { class: 'mu-tipos' }, big.itens.map((f) => el('li', { class: 'mu-linha' }, el('label', {}, this._marca(f.nome, [f], `t:${f.nome}`), el('span', {}, f.nome), el('b', {}, fmtNum(c.fin[f.nome] || 0))), this._acoes(f.nome, [f], `t:${f.nome}`)))) : null);
    const pequenas = gs.filter((g) => g !== big).map((g) => {
      const dica = [g.itens.length > 1 ? `${g.itens.length} tipos` : '', COMERCIO.includes(g.nome) ? 'segmentos' : g.nome === 'Religioso' ? 'por religião' : ''].filter(Boolean).join(' e ');
      const abrir = () => { this.grande = g.nome; this.segAberto = null; this.atualizar(); this.rol.scrollTop = 0; };
      return el('section', { class: `mu-ficha${apagada(g)}`, 'data-ficha': g.nome },
        el('button', { type: 'button', class: 'mu-abre', 'data-k': `a:${g.nome}`, title: `Abrir a ficha ${g.nome}`, onclick: abrir }, this.mapa(g, 92),
          el('span', {}, el('span', { class: 'mu-nome' }, g.nome), el('strong', {}, fmtNum(n(g))), el('small', {}, dica))),
        el('div', { class: 'mu-acoes' }, this._marca(g.nome, g.itens, `g:${g.nome}`), this._acoes(g.nome, g.itens, `g:${g.nome}`)));
    });
    return [etiquetas, el('div', { class: 'mu-fichas' }, grande, pequenas), this._camadas()];
  }

  /** Barras dos segmentos (0) ou das religiões (1); tocar abre as especialidades. */
  _segmentos(tipo) {
    if (!this.seg) return null;
    const c = this.contar(), { segmentos, especialidades, comerciais } = this.seg;
    const barra = (id, nome, n, max, toque, k) => el('li', {}, el('button', { type: 'button', 'data-k': k, 'aria-pressed': id ? String(this.tags.has(id)) : null, onclick: toque },
      el('span', {}, nome), el('i', { style: `width:${Math.max(2, Math.round((n / max) * 42))}px` }), el('b', {}, fmtNum(n))));
    const ids = segmentos.map((_, i) => i).filter((i) => (i >= comerciais) === !!tipo && c.seg[i]).sort((a, b) => c.seg[b] - c.seg[a]);
    const s = this.segAberto;
    if (s !== null && ids.includes(s)) {
      const es = especialidades.map(([x], i) => (x === s && c.esp[i] ? i : -1)).filter((i) => i >= 0).sort((a, b) => c.esp[b] - c.esp[a]);
      return el('div', { class: 'mu-seg' }, el('button', { type: 'button', class: 'mu-volta', 'data-k': 'segvolta', onclick: () => { this.segAberto = null; this.atualizar(); } }, icone('seta', 16), segmentos[s]),
        el('ul', {}, barra(`s${s}`, 'Todos', c.seg[s], c.seg[s], () => this.marcarTag(`s${s}`), `s${s}`), es.map((i) => barra(`e${i}`, especialidades[i][1], c.esp[i], c.seg[s], () => this.marcarTag(`e${i}`), `e${i}`))));
    }
    const max = Math.max(1, ...ids.map((i) => c.seg[i]));
    const cabem = this.tudo || ids.length <= 9 ? ids : ids.slice(0, 8);
    return el('div', { class: 'mu-seg' }, el('ul', {}, cabem.map((i) => {
      const unica = especialidades.filter(([x], j) => x === i && c.esp[j]).length < 2; // sem subdivisão: o toque já filtra
      const li = barra(unica ? `s${i}` : null, segmentos[i], c.seg[i], max, () => { if (unica) { this.marcarTag(`s${i}`); return; } this.segAberto = i; this.atualizar(); }, `s${i}`);
      if (!unica && [...this.tags].some((t) => (t[0] === 's' ? +t.slice(1) : especialidades[+t.slice(1)][0]) === i)) li.firstChild.classList.add('tem');
      return li;
    })), ids.length > 9 ? el('button', { type: 'button', class: 'mu-mais', 'data-k': 'mais', onclick: () => { this.tudo = !this.tudo; this.atualizar(); } }, this.tudo ? 'Mostrar menos' : `Ver os ${ids.length} segmentos`)
      : el('small', {}, tipo ? 'Toque na religião para filtrar' : 'Toque no segmento para ver as especialidades'));
  }

  _camadas() {
    const lv = this.lv, d = lv.dados, ve = (b) => { const i = d.bairros.indexOf(b); return i < 0 || lv.opcoes.bairros[i] !== false; };
    const verde = (a) => lv.ehAreaVerde(a), kb = d.bocas.colunas.indexOf('Bairro');
    const bloco = (id, nome, n, ligado, toque) => el('button', { type: 'button', class: 'mu-bloco', id: `lv-${id}`, 'data-k': `c:${id}`, 'aria-pressed': String(!!ligado), onclick: toque }, icone(id, 20), el('b', {}, n ? fmtNum(n) : ''), el('span', {}, nome));
    const chave = (id, nome, n) => bloco(id, nome, n, lv.opcoes[id], () => { lv.opcoes[id] = !lv.opcoes[id]; if (id === 'edificacoes') { lv._gravar(); lv._edificacoes(); this.atualizar(); } else this.aplicar(); });
    return el('div', { class: 'mu-blocos', role: 'group', 'aria-label': 'Outras camadas' },
      chave('ruas', 'Ruas e avenidas'), chave('imoveis', 'Imóveis públicos', d.areas.filter((a) => !verde(a) && ve(a.bai)).length),
      chave('verdes', 'Praças e áreas verdes', d.areas.filter((a) => verde(a) && ve(a.bai)).length), chave('bocas', 'Bocas de lobo', d.bocas.linhas.filter((b) => ve(b.v[kb])).length),
      chave('postes', 'Postes', this.seg?.postes), chave('edificacoes', 'Edificações em 3D', (lv.bairroDosPredios || []).filter(ve).length),
      bloco('escolas', 'Escolas e cursos', this._nEscolas(), lv.opcoes.escolas, () => this.ir('escolas')), bloco('regioes', 'Regiões de visita', lv.regioes?.regioes?.length, lv.regioes?.ligado, () => this.ir('regioes')));
  }
  _nEscolas() { if (!this.lv.escolas.itens) this.lv.escolas.preparar(this.lv); return this.lv.escolas.itens?.length; }

  _volta(nome) { return el('button', { type: 'button', class: 'mu-volta', 'data-k': 'volta', onclick: () => this.ir('mural') }, icone('seta', 18), nome); }
  _escolas() { const ul = el('ul', { class: 'lv-legenda' }); this.lv._legendaEscolas(ul); return [this._volta('Escolas e cursos'), ul]; }
  _regioes() { const ul = el('ul', { class: 'lv-legenda' }); this.lv.regioes?.montarEm(ul); return [this._volta('Regiões de visita'), ul]; }

  _cadastro() {
    const lv = this.lv, d = lv.dados;
    lv._contarPedidos();
    return [this._volta('Cadastro'),
      el('p', { class: 'nota' }, 'Toque em um lote no mapa: a ficha e o cadastro dele abrem à direita.'),
      el('h3', { class: 'subtitulo' }, 'Cadastro dos lotes desta conta'),
      el('div', { class: 'linha-botoes' },
        el('button', { class: 'botao', onclick: () => lv.cadastro.baixarPlanilha() }, 'Planilha'),
        el('button', { class: 'botao-texto', onclick: () => lv.cadastro.baixar() }, 'Baixar cópia'),
        el('label', { class: 'botao-texto cl-importar' }, 'Trazer cópia', el('input', { type: 'file', accept: '.json,application/json', onchange: async (e) => {
          const a = e.target.files[0]; e.target.value = ''; if (!a) return;
          try { aviso(`${fmtNum(await lv.cadastro.importar(a))} lotes trazidos.`); } catch (x) { aviso(`Não foi possível trazer a cópia: ${x.message}`, 'alerta'); } } }))),
      el('h3', { class: 'subtitulo' }, 'Pedidos de manutenção'), lv.caixaManut,
      el('div', { class: 'linha-botoes' }, el('button', { class: 'botao', onclick: () => relatorioImpressao() }, 'Relatório para imprimir'),
        el('button', { class: 'botao-texto', onclick: () => relatorioCSV() }, 'Baixar planilha (CSV)')),
      el('p', { class: 'nota' }, `${fmtNum(d.lotes.length)} lotes, ${fmtNum(d.contagem?.empresas ?? (d.empresas.linhas.length + (d.empresas_sem_lote?.linhas.length || 0)))} empresas, ${fmtNum(d.areas.length)} áreas públicas e ${fmtNum(d.eleitoral.pontos.length)} locais de votação.`)];
  }
}
