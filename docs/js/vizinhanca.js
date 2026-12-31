// Pré-carga da vizinhança (passo 10, 1.97.0). Com o mapa parado e a tela pronta, os dados da faixa em volta da tela (um
// bloco para cada lado) são lidos antes, com prioridade abaixo de tudo: ao arrastar o mapa, o que entra já está na
// memória. Só lê e abre os arquivos nas linhas de trabalho; nada é desenhado antes da hora. Ao mover, para de pedir.
const ESPERA = 600; // ms com a câmera parada
const JUNTOS = 2;   // leituras ao mesmo tempo

export class Vizinhanca {
  constructor(viewer) {
    Object.assign(this, { viewer, vez: 0, movendo: false, ac: null });
    const { camera, imageryLayers } = viewer;
    camera.moveStart.addEventListener(() => { this.movendo = true; this._parar(); });
    camera.moveEnd.addEventListener(() => { this.movendo = false; this.agendar(); });
    imageryLayers.layerAdded.addEventListener(() => this.agendar());
  }

  /** Para de pedir: o que ainda está na fila sai dela; o que já está sendo lido termina (quase sempre serve à tela nova). */
  _parar() { this.vez++; this.ac?.abort(); this.ac = null; }

  agendar() {
    if (navigator.connection?.saveData) return; // aparelho em economia de dados
    this._parar();
    const vez = this.vez;
    let tentativas = 0;
    const olhar = () => {
      if (vez !== this.vez || this.movendo) return;
      if (this.viewer.scene.globe.tilesLoaded) this._ler().catch(() => {});
      else if (++tentativas < 100) setTimeout(olhar, ESPERA);
    };
    setTimeout(olhar, ESPERA);
  }

  /** Blocos em volta dos que estão na tela, por camada que sabe ler antes (`antecipar`), do mais perto para o mais longe. */
  _emVolta() {
    const naTela = new Map(); // provedor -> { nivel, blocos }
    for (const b of this.viewer.scene.globe._surface._tilesToRender) for (const { readyImagery: m } of b.data?.imagery || []) {
      const p = m?.imageryLayer?.imageryProvider;
      if (!p?.antecipar || !m.imageryLayer.show) continue;
      let r = naTela.get(p);
      if (!r || m.level > r.nivel) naTela.set(p, r = { nivel: m.level, blocos: new Map() }); // só o nível mais detalhado
      if (m.level === r.nivel) r.blocos.set(`${m.x}/${m.y}`, [m.x, m.y]);
    }
    const lista = [];
    for (const [provedor, { nivel, blocos }] of naTela) {
      const todos = [...blocos.values()], cx = todos.reduce((s, b) => s + b[0], 0) / todos.length, cy = todos.reduce((s, b) => s + b[1], 0) / todos.length;
      const novos = new Map();
      for (const [x, y] of todos) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const k = `${x + i}/${y + j}`;
        if (!blocos.has(k)) novos.set(k, { provedor, nivel, x: x + i, y: y + j, d: Math.hypot(x + i - cx, y + j - cy) });
      }
      lista.push(...novos.values());
    }
    return lista.sort((a, b) => a.d - b.d);
  }

  async _ler() {
    const lista = this._emVolta(), { signal } = (this.ac = new AbortController());
    await Promise.all(Array.from({ length: JUNTOS }, async () => {
      while (lista.length && !signal.aborted) { const { provedor, x, y, nivel } = lista.shift(); await provedor.antecipar(x, y, nivel, signal).catch(() => {}); }
    }));
  }
}
