// Painel "Camadas": os serviços do Mapa Fácil reorganizados em projetos temáticos.
//
// Cada projeto (grupo) reúne camadas de um ou mais serviços do servidor municipal;
// um serviço pode aparecer em mais de um projeto (ex.: Limites → Zonas Eleitorais e
// Limites Administrativos). O desenho continua sendo um por serviço: as camadas de
// todos os projetos ligados que usam o serviço são pedidas juntas.
import { BASE } from './mapavetorial.js';
import { CFG } from './config.js';
import { $$, el, pedirJSON, debounce, semAcento, aviso, fmtNum } from './util.js';
import { provedorExport } from './globo.js';
import { temServico, ProvedorTema, imagemLocal } from './banco.js';
import { idsDaFicha } from './mapavetorial.js';

/** Organização dos projetos. `ids` lista camadas (folhas ou grupos) do serviço; sem `ids`, entra o serviço todo. */
export const ORGANIZACAO = [

  { chave: 'base', titulo: 'Base Cadastral', especial: 'base', fontes: [{ tema: 'Feature_Base' }] },
  // Cadastro Imobiliário (1.41): áreas verdes e imóveis públicos (com os equipamentos), edificações em 3D, Planta de
  // Valores, Patrimônio Histórico, Regularização Fundiária, Documentação de Bairros e Uso do Solo, num título só.
  { chave: 'edificacoes', titulo: 'Cadastro Imobiliário', especial: 'cadastro', semFerramentas: true, semOpacidade: true, fontes: [
    // 1.57 (Alterações, título II): Circunscrição; Áreas Públicas (praças, parques e áreas de uso comum, por esfera;
    // "Não identificado" junto de Municipal); Imóveis Públicos (por esfera); Grande Equipamento (painel); Áreas Particulares
    // (Prédios, Condomínios, Planta de Valores, Particular, Glebas, Vazios, Unidades Territoriais); Cadastro Imobiliário
    // (Proprietário); Patrimônio Histórico; Documentação de Bairros.
    { tema: 'Mapa_Limites', ids: [3], sub: 'Circunscrição do Registro de Imóveis' },
    { tema: 'Mapa_UsoDoSoloNew', ids: [10, 8, 9, 12], sub: 'Áreas Públicas', plano: true, juntar: { 10: [12] } },
    { tema: 'Mapa_UsoDoSoloNew', ids: [3, 1, 2], sub: 'Imóveis Públicos', plano: true, nomes: { 1: 'Estadual' } },
    { tema: 'Mapa_Edificios', ids: [7], sub: 'Áreas Particulares' }, // 1.67: hierarquia padrão (o subtítulo liga e desliga os itens)
    { tema: 'Mapa_UsoDoSoloNew', ids: [11, 14, 16], sub: 'Áreas Particulares', plano: true },
    // Unidades Territoriais (Mapa_Simplifica_Goiania_UsoDoSolo): o serviço não está no banco de dados do sistema — o item
    // falhava ao carregar e foi retirado até a extração desses dados (1.67)
    { tema: 'Mapa_UsoDoSoloNew', ids: [4, 5, 6], sub: 'Cadastro Imobiliário (Proprietário)', plano: true, juntar: { 4: [6] } }, // "Não Identificado" junto de Particular
    { tema: 'Mapa_PatrimonioHistorico', sub: 'Patrimônio Histórico' },
    { tema: 'Mapa_PontosNotaveis', ids: [3], sub: 'Patrimônio Histórico' },
    { tema: 'Mapa_Documentacao', sub: 'Documentação de Bairros' },
    { tema: 'Mapa_OcupacaoIlegal', sub: 'Documentação de Bairros' },
    { tema: 'Mapa_UsoDoSoloNew', ids: [13], sub: 'Documentação de Bairros' },
  ] },
  // Comércio (1.60): os comércios de Goiânia por tipo (Mapa Fácil, cadastro de atividades e SIGGO)
  { chave: 'comercio', titulo: 'Comércio', marcadores: true, especial: 'comercio', semFerramentas: true, semOpacidade: true, fontes: [
    { tema: 'Mapa_Acessibilidade', ids: [22], sub: 'Shopping centers' },
    { tema: 'Mapa_Acessibilidade', ids: [23, 24], sub: 'Hipermercados e supermercados', plano: true },
    { tema: 'Mapa_Acessibilidade', ids: [25], sub: 'Lojas de departamentos e magazines' },
    { tema: 'Mapa_Acessibilidade', ids: [28, 29, 30], sub: 'Bancos', plano: true },
  ] },
  // Energia (1.56): sem opacidade; Postes e Iluminação pública (Poste, Barramento Poste, Potência da Lâmpada) e as redes na ordem pedida
  { chave: 'energia', titulo: 'Energia', semFerramentas: true, semOpacidade: true, fontes: [
    { tema: 'Mapa_Energia', ids: [4, 1, 3], sub: 'Postes e Iluminação pública', plano: true },
    { tema: 'Mapa_Energia', ids: [8], sub: 'Rede Elétrica Secundária' }, // 1.68: Secundária acima da Primária
    { tema: 'Mapa_Energia', ids: [7], sub: 'Rede Elétrica Primária' },
    { tema: 'Mapa_Energia', ids: [6], sub: 'Rede Elétrica Abastecimento' },
    { tema: 'Mapa_Energia', ids: [5], sub: 'Subestação de Energia' },
  ] },
  { chave: 'saneamento', titulo: 'Saneamento', semFerramentas: true, semOpacidade: true, fontes: [{ tema: 'Mapa_Sanemanento' }] },
  // Drenagem Pluvial: base própria da A.M.C. (drenagem.js), ligada à parte, sem desligar os mapas de eleição.
  { chave: 'drenagem', titulo: 'Drenagem Pluvial', especial: 'drenagem', proprio: true, independente: true, semConta: true, fontes: [{ tema: 'Mapa_Sanemanento', ids: [] }] },
  // Vias e Mobilidade (1.37): avenidas, transporte coletivo, vias sem asfalto e propostas (viario.js) e o Trânsito
  // (transito.js) num só projeto, com desenho próprio (sem as escalas nem os rótulos do Mapa Fácil).
  { chave: 'viario', titulo: 'Vias e Mobilidade', especial: 'viario', proprio: true, independente: true, fontes: [{ tema: 'Mapa_RedeViaria', ids: [16] }] },
  // Acessibilidade e Serviços (1.42): incorpora Serviços Públicos (Guarda Civil, Cultura, CRAS e CREAS, do recadastramento)
  // e deixa de repetir o que já está em outro marcador: endereços duplicados (43-46: educação, saúde, shopping e escolas
  // SIEG) e as plataformas e linhas de ônibus (41-42), que ficam em Vias e Mobilidade → Transporte Coletivo.
  // Acessibilidade e Serviços (1.60): por área — Segurança, Cultura e Assistência Social (painel, do recadastramento),
  // Educação, Saúde, Outros e COMURG. Comércio e bancos têm título próprio; terminais de ônibus estão em Vias e Mobilidade.
  { chave: 'servicos', titulo: 'Acessibilidade e Serviços', marcadores: true, especial: 'geo360', semFerramentas: true, semOpacidade: true, fontes: [
    { tema: 'Mapa_Acessibilidade', ids: [1, 2, 3, 5, 6, 7, 8, 9], sub: 'Educação', plano: true },
    { tema: 'Mapa_Acessibilidade', ids: [11, 13, 14, 15, 16, 17, 18, 19], sub: 'Saúde', plano: true },
    { tema: 'Mapa_Acessibilidade', ids: [33, 35, 36, 37], sub: 'Outros', plano: true },
    { tema: 'Mapa_COMURG', sub: 'COMURG' },
  ] },
  // Telecomunicação (1.56): sem opacidade; Pontos de Interesse e Fibra MetroGyn num botão só
  { chave: 'telecom', titulo: 'Telecomunicação', semFerramentas: true, semOpacidade: true, fontes: [
    { tema: 'Mapa_TelecomunicacaoNew', ids: [0] },
    { tema: 'Mapa_TelecomunicacaoNew', ids: [1, 2], sub: 'Fibra MetroGyn', fundido: true },
  ] },
  // Meio Ambiente (1.56): sem opacidade; Vegetação (árvores, plantios e vegetação; sem "Remoção de Toco") e Topografia
  { chave: 'meio', titulo: 'Meio Ambiente', semFerramentas: true, semOpacidade: true, fontes: [
    { tema: 'Mapa_MeioAmbiente', ids: [0, 1, 8, 10, 11, 12, 13] },
    { tema: 'Mapa_MeioAmbiente', ids: [3, 4, 9], sub: 'Vegetação', plano: true },
    { tema: 'Mapa_MeioAmbiente', ids: [6, 7, 14], sub: 'Topografia' },
    { tema: 'Mapa_PUAMA', sub: 'PUAMA' },
  ] },
  // Regulação e Arrecadação (1.39): legislação, Modelo Espacial, documentação de bairros, tributário e fiscalização.
  { chave: 'legislacao', titulo: 'Regulação e Arrecadação', semFerramentas: true, fontes: [
    { tema: 'Mapa_Legislacao', sub: 'Legislação Municipal' },
    { tema: 'Mapa_ModeloEspacial', sub: 'Modelo Espacial (LC 171/2007)' },
    { tema: 'Mapa_Tributario_Web', sub: 'Tributário' },
    { tema: 'Mapa_Fiscalizacao', sub: 'Fiscalização' },
  ] },
  // Geo360 (atualização 2024-2025): dados públicos do portal da Prefeitura que não vinham do Mapa Fácil (geo360.js).
  // Mapas de eleição: desenho próprio (eleicoes.js), um de cada vez.
  // Eleições (1.70): Zonas Eleitorais e Conselho Tutelar como subtópicos de um título só. Os dois continuam funcionando
  // como antes (um mapa de eleição de cada vez, edição das divisas na janela da zona); só a disposição no painel mudou.
  { chave: 'eleicoes', titulo: 'Eleições', especial: 'eleicoes', proprio: true, independente: true, semConta: true, fontes: [{ tema: 'Mapa_Limites', ids: [] }] },
  { chave: 'eleitoral', titulo: 'Zonas Eleitorais', especial: 'eleitoral', proprio: true, oculto: true, fontes: [{ tema: 'Mapa_Limites', ids: [10] }] },
  { chave: 'conselho', titulo: 'Conselho Tutelar', especial: 'conselho', proprio: true, oculto: true, fontes: [{ tema: 'Mapa_Limites', ids: [10] }] },
  // Zonas Municipais (1.43): os quatro planos de proteção do espaço aéreo como subtópicos (sem a pasta PZPA, que não
  // tinha concorrente) e os Limites Administrativos.
  { chave: 'zonas', titulo: 'Zonas Municipais', semFerramentas: true, fontes: [
    { tema: 'Mapa_PontosNotaveis', ids: [5], sub: 'Plano Básico de Zona e Proteção de Aeródromo (PBZPA)' },
    { tema: 'Mapa_PontosNotaveis', ids: [20], sub: 'Plano Básico de Zona e Proteção de Heliponto (PBZPH)' },
    { tema: 'Mapa_PontosNotaveis', ids: [25], sub: 'Plano Específico de Zoneamento de Ruído (PEZR)' },
    { tema: 'Mapa_PontosNotaveis', ids: [31], sub: 'Plano de Zona de Proteção de Auxílios à Navegação Aérea (PZPANA)' },
    { tema: 'Mapa_Limites', ids: [0, 4, 5, 6, 7], sub: 'Limites Administrativos' },
  ] },
];

export class Camadas {
  /**
   * especiais: { eleitoral(caixa, grupo), edificacoes(caixa, grupo) } montam conteúdo próprio no topo do projeto;
   * servicos: módulo de marcadores (Acessibilidade e Serviços).
   */
  constructor(globo, catalogo, raiz, { especiais = {}, servicos = null } = {}) {
    this.globo = globo;
    this.temas = catalogo.temas;
    this.raiz = raiz;
    this.especiais = especiais;
    this.servicos = servicos;
    this.aoMudar = () => {};
    this.porTema = new Map(); // chave do serviço -> { tema, camada (Cesium), opacidade, legenda, avisou }
    for (const t of this.temas) {
      t._porId = new Map(t.camadas.map((c) => [c.id, c]));
      this.porTema.set(t.chave, { tema: t, camada: null, opacidade: 1, legenda: null });
    }
    this.grupos = this._organizar();
    // Redesenho adiado POR SERVIÇO: antes um único adiamento fazia cada serviço cancelar o anterior, e num projeto com
    // várias fontes (ex.: Cadastro Imobiliário) só o último era desenhado (1.43).
    const pendentes = new Set();
    const aplicarPendentes = debounce(() => { const lista = [...pendentes]; pendentes.clear(); for (const c of lista) this._aplicar(c); }, 350);
    this._redesenhar = (chave) => { pendentes.add(chave); aplicarPendentes(); };
    this._montar();
  }

  // ------------------------------------------------------------ organização
  _folhasSob(t, id) {
    const c = t._porId.get(id);
    if (!c) return [];
    if (!c.grupo) return [id];
    return t.camadas.filter((x) => x.pai === id).flatMap((x) => this._folhasSob(t, x.id));
  }

  _paisVisiveis(t, c) {
    let pai = t._porId.get(c.pai);
    while (pai) { if (!pai.visivel) return false; pai = t._porId.get(pai.pai); }
    return true;
  }

  _organizar() {
    const usados = new Set();
    const grupos = [];
    const montar = (def) => {
      const fontes = [];
      for (const f of def.fontes) {
        const t = this.temas.find((x) => x.chave === f.tema);
        if (!t) continue;
        usados.add(t.chave);
        const folhas = new Set(f.ids ? f.ids.flatMap((id) => this._folhasSob(t, id)) : t.camadas.filter((c) => !c.grupo).map((c) => c.id));
        // Camadas exibidas: as folhas permitidas e os grupos acima delas.
        const nos = new Set(folhas);
        for (const id of folhas) { let c = t._porId.get(t._porId.get(id).pai); while (c) { nos.add(c.id); c = t._porId.get(c.pai); } }
        const padrao = t.somente_consulta
          ? CFG.consultaPadrao.filter((id) => folhas.has(id))
          : [...folhas].filter((id) => { const c = t._porId.get(id); return c.visivel && this._paisVisiveis(t, c); });
        // Energia: ao ligar o projeto, já vêm os postes e a iluminação pública (desenho 3D, energia3d.js).
        if (t.chave === 'Mapa_Energia') for (const id of [1, 4]) if (folhas.has(id) && !padrao.includes(id)) padrao.push(id);
        // 1.43: nada marcado de saída (o mapa só mostra o que a pessoa marcar); só a Energia já vem com postes e
        // iluminação, a pedido do titular. O "padrão do portal" continua guardado em `padrao`.
        fontes.push({ tema: t, sub: f.sub || '', plano: !!f.plano, fundido: !!f.fundido, ordem: f.ids || [], naoMarcaTudo: !!f.naoMarcaTudo, juntar: f.juntar || {}, nomes: f.nomes || {}, folhas, nos, padrao, sel: new Set() }); // nada marcado de saída: cada item é independente
      }
      if (!fontes.length) return;
      const consulta = fontes.every((f) => f.tema.somente_consulta);
      // Base Cadastral: o interruptor segue o desenho (BASE.ligado), que começa desligado — mapa limpo ao abrir.
      grupos.push({ ...def, oculto: !!def.oculto, fontes, consulta, ligado: def.chave === 'base' ? !!BASE.ligado : consulta, opacidade: 1 });
    };
    ORGANIZACAO.forEach(montar);
    // Serviços que a organização não cita (o catálogo pode crescer): cada um vira um projeto próprio.
    // serviços sem dados no banco do sistema não viram projeto (ex.: Simplifica Goiânia – Uso do Solo, 1.67)
    const SEM_DADOS = new Set(['Mapa_Simplifica_Goiania_UsoDoSolo']);
    for (const t of this.temas) if (!usados.has(t.chave) && !SEM_DADOS.has(t.chave)) montar({ chave: t.chave, titulo: t.titulo, fontes: [{ tema: t.chave }] });
    return grupos;
  }

  grupo(chave) { return this.grupos.find((g) => g.chave === chave); }

  // ------------------------------------------------------------- interface
  _montar() {
    const busca = el('input', { type: 'search', class: 'campo', placeholder: 'Filtrar camadas…',
      'aria-label': 'Filtrar camadas', oninput: (e) => this._filtrar(e.target.value) });
    const lista = el('div', { class: 'grupo-temas' });
    // grupos "ocultos" (Zonas Eleitorais e Conselho Tutelar) funcionam por dentro e aparecem como subtópicos de Eleições
    for (const g of this.grupos) { const no = this._montarGrupo(g); if (g.oculto) no.hidden = true; lista.append(no); }
    this.raiz.append(busca, el('h3', { class: 'subtitulo' }, 'Projetos'), lista);
  }

  _total(g) { return g.fontes.reduce((s, f) => s + f.folhas.size, 0); }

  _montarGrupo(g) {
    const liga = el('input', { type: 'checkbox', class: 'tema-liga', 'aria-label': `Ligar ${g.titulo}`,
      onchange: (ev) => { if (!ev.target.checked) this._desmarcarTudo(g); this.ligar(g.chave, ev.target.checked); } });
    liga.checked = g.ligado;
    liga.disabled = g.consulta && g.chave !== 'base'; // a Base Cadastral liga e desliga o desenho cadastral da cidade
    const conta = el('small', { class: 'tema-conta' });
    const corpo = el('div', { class: 'tema-corpo', hidden: true });
    const titulo = el('button', { class: 'tema-titulo', 'aria-expanded': 'false', onclick: () => {
      const abre = corpo.hidden;
      if (abre && !corpo.dataset.pronto) { this._montarCorpo(g, corpo); corpo.dataset.pronto = '1'; corpo.addEventListener('change', () => this._aoMudarCorpo(g)); }
      corpo.hidden = !abre;
      titulo.setAttribute('aria-expanded', String(abre));
      if (abre) this.atualizarEscala();
    } }, el('span', {}, g.titulo), conta);
    const texto = semAcento(`${g.titulo} ${g.fontes.map((f) => `${f.sub} ${f.tema.titulo} ${f.tema.camadas.filter((c) => f.nos.has(c.id)).map((c) => c.nome).join(' ')}`).join(' ')}`);
    const no = el('section', { class: 'tema', dataset: { chave: g.chave, texto } },
      el('div', { class: 'tema-topo' }, el('label', { class: 'interruptor' }, liga, el('span', {})), titulo), corpo);
    Object.assign(g, { no, liga, conta, corpo });
    this._atualizarConta(g);
    return no;
  }

  _montarCorpo(g, corpo) {
    if (g.especial && this.especiais[g.especial]) {
      const caixa = el('div', { class: 'tema-especial' });
      corpo.append(caixa);
      this.especiais[g.especial](caixa, g);
    }
    let noFim = null;
    if (g.consulta && g.chave === 'base') {
      // opções montadas pelo especial "base" (app.js)
    } else if (g.consulta) {
      corpo.append(el('p', { class: 'nota' }, 'Ficha do local (clique no mapa): marque o que deve aparecer.'));
    } else if (g.proprio) {
      // desenho próprio: sem opacidade nem legenda do servidor
    } else {
      const faixa = el('input', { type: 'range', min: 10, max: 100, value: Math.round(g.opacidade * 100),
        'aria-label': 'Opacidade', oninput: (ev) => this.opacidade(g.chave, ev.target.value / 100) });
      const legenda = el('div', { class: 'legenda', hidden: true });
      // 1.44: padrão único — só a opacidade, no fim do projeto (sem Legenda, Padrão nem textos)
      void legenda;
      if (!g.semOpacidade) noFim = () => corpo.prepend(el('div', { class: 'tema-ferramentas' }, el('label', { class: 'rotulo-faixa' }, 'Opacidade', faixa))); // primeira opção, logo abaixo do título
    }
    // Base Cadastral: as camadas são controladas pelas opções do próprio projeto (sem lista repetida).
    for (const f of (g.proprio || g.chave === 'base' ? [] : g.fontes)) {
      const filhosDe = (pai) => f.tema.camadas.filter((c) => c.pai === pai && f.nos.has(c.id));
      // Padrão (1.47): o que está no nível de título/subtítulo tem interruptor — inclusive itens soltos ao lado de
      // subtítulos (ex.: Glebas, Vazios Urbanos em Uso do Solo) e itens logo abaixo do título do projeto; só os itens
      // DENTRO de um subtítulo (todos do mesmo nível sem pastas) usam caixa de marcação.
      const montar = (pai, dentroDeSub) => {
        // pasta com uma camada só, de mesmo nome (ex.: Planta de Valores): uma marcação só
        const soEscalas = (c) => c.grupo && filhosDe(c.id).length > 0 && filhosDe(c.id).every((x) => /^Escala/i.test(String(x.nome || '')));
        // fonte "plana": só as camadas finais, sem as pastas (ex.: Postes e Iluminação pública)
        const juntados = new Set(Object.values(f.juntar).flat());
        const base = f.plano && pai === inicioPlano ? f.tema.camadas.filter((c) => !c.grupo && f.folhas.has(c.id) && !juntados.has(c.id)).map((c) => (f.nomes[c.id] ? { ...c, nome: f.nomes[c.id] } : c)).sort((a, b) => f.ordem.indexOf(a.id) - f.ordem.indexOf(b.id)) : filhosDe(pai);
        const itens = base.map((c) => {
          const f1 = c.grupo ? filhosDe(c.id) : [];
          const x = f1.length === 1 && String(f1[0].nome || '').trim() === String(c.nome || '').trim() ? f1[0] : c;
          // pasta só com "Escala 64000 / 256000": um item só, com as escalas incorporadas (1.56)
          return soEscalas(x) ? { ...x, grupo: false, _pasta: true } : x;
        });
        if (!itens.length) return null;
        const misto = itens.some((c) => c.grupo);
        return el('ul', { class: 'arvore' }, itens.map((c) => {
          const caixa = el('input', { type: 'checkbox', dataset: { tema: f.tema.chave, id: c.id },
            onchange: (ev) => this._marcar(g, f, c, ev.target.checked) });
          const faixa = this._faixaEscala(f.tema, c);
          const comoTitulo = c.grupo || !dentroDeSub; // item dentro de subtítulo: sempre caixa de marcação (1.50)
          void misto;
          const rotulo = comoTitulo
            ? el('label', { class: 'linha-chave' }, el('span', { class: c.grupo ? 'abre-sub' : '' }, el('strong', {}, c.nome || `Camada ${c.id}`)), el('span', { class: 'interruptor' }, caixa, el('span', {})))
            : el('label', {}, caixa, el('span', {}, c.nome || `Camada ${c.id}`));
          return el('li', { class: c.grupo ? 'no-grupo' : 'no-folha', dataset: { min: faixa.min, max: faixa.max } }, rotulo, c.grupo ? montar(c.id, true) : null);
        }));
      };
      const inicioPlano = -1;
      let inicio = -1;
      if (f.sub && !f.plano) for (let r = filhosDe(-1); r.length === 1 && r[0].grupo; r = filhosDe(r[0].id)) inicio = r[0].id;
      // subtítulo que junta mais de uma fonte (ex.: Uso do Solo + Simplifica Goiânia): o primeiro nível de cada fonte fica
      // no nível de subtítulo (interruptor), para todas ficarem iguais
      // Dentro de um subtítulo os itens são caixa de marcação. Só quando o subtítulo mistura pastas e itens soltos (ex.:
      // "Edificações e Uso do Solo": Cadastro Imobiliário (Proprietário) ao lado de Glebas), os itens soltos ficam no nível
      // de subtítulo, com interruptor (1.50).
      const raizDe = (x) => {
        if (x.plano) return []; // fonte plana: só camadas finais (marcadores), nunca pastas
        const fd = (pai) => x.tema.camadas.filter((c) => c.pai === pai && x.nos.has(c.id));
        let r = fd(-1);
        while (r.length === 1 && r[0].grupo) r = fd(r[0].id);
        return r;
      };
      const doMesmoSub = g.fontes.filter((x) => x.sub === f.sub);
      const subMisto = !!f.sub && doMesmoSub.length > 1 && doMesmoSub.some((x) => raizDe(x).some((c) => c.grupo));
      const arvore = montar(inicio, !!f.sub && !subMisto);
      if (!arvore) continue;
      if (f.sub) {
        // fontes com o mesmo título ficam juntas no mesmo subtópico, com um interruptor que liga e desliga todos os itens
        let caixaSub = [...corpo.querySelectorAll(':scope > .compartimento')].find((d) => d.dataset.sub === f.sub);
        if (!caixaSub) {
          const chaveSub = el('input', { type: 'checkbox', onchange: (ev) => {
            // 1.57: o estado pedido é guardado antes do laço — cada item, ao mudar, atualizava este interruptor e os
            // seguintes eram religados (o subtítulo "não desligava" ou desligava um por um)
            const alvo = ev.target.checked;
            // Áreas Particulares (1.66): ligar o subtítulo não marca os itens de baixo — só abre a lista, e cada item é
            // marcado por si; desligar o subtítulo desmarca todos.
            if (alvo && g.fontes.some((x) => x.sub === f.sub && x.naoMarcaTudo)) {
              caixaSub.classList.add('aberto'); caixaSub.querySelector('.titulo-sub')?.classList.add('aberto');
              ev.target.checked = !!caixaSub.querySelector('ul.arvore input:checked, .sub-extra .item-marcacao input:checked');
              return;
            }
            for (const c of caixaSub.querySelectorAll(':scope > ul.arvore > li > label input[data-id], :scope > .sub-extra .item-marcacao input')) {
              if (c.checked !== alvo) { c.checked = alvo; c.dispatchEvent(new Event('change', { bubbles: true })); }
            }
            ev.target.checked = alvo;
          } });
          caixaSub = el('div', { class: 'compartimento', dataset: { sub: f.sub } },
            el('label', { class: 'linha-chave titulo-sub' }, el('span', { class: 'abre-sub' }, el('strong', {}, f.sub)), el('span', { class: 'interruptor' }, chaveSub, el('span', {}))));
          caixaSub._chave = chaveSub;
          corpo.append(caixaSub);
        }
        caixaSub.append(arvore);
      } else corpo.append(arvore);
    }
    noFim?.();
    // subtítulo com um item só (contado depois de todas as fontes): o interruptor basta, sem a lista
    for (const comp of corpo.querySelectorAll('.compartimento')) {
      const unico = comp.querySelectorAll('ul.arvore input[data-id]').length === 1 || g.fontes.some((x) => x.sub === comp.dataset.sub && x.fundido);
      comp.classList.toggle('unico', unico);
      for (const ul of comp.querySelectorAll(':scope > ul.arvore')) ul.hidden = unico;
    }
    if (!corpo._recolhe) {
      corpo._recolhe = true;
      corpo.addEventListener('click', (ev) => {
        const nome = ev.target.closest('.linha-chave > span:first-child');
        if (!nome || ev.target.closest('.interruptor')) return;
        const lab = nome.parentElement;
        if (lab.classList.contains('dren-sub-linha') || lab.classList.contains('item-marcacao')) return; // item: o clique só marca (1.59)
        const comp = lab.classList.contains('titulo-sub') ? lab.parentElement : null;
        const li = lab.parentElement?.classList.contains('no-grupo') ? lab.parentElement : null;
        const irmaos = [];
        for (let x = lab.nextElementSibling; x && (x.classList.contains('dren-sub-linha') || x.classList.contains('item-marcacao')); x = x.nextElementSibling) irmaos.push(x);
        if (!comp && !li && !irmaos.length) return; // título sem itens: o clique liga e desliga, como antes
        ev.preventDefault();
        const alvo = comp || li || lab;
        const aberto = !alvo.classList.contains('aberto');
        alvo.classList.toggle('aberto', aberto);
        lab.classList.toggle('aberto', aberto);
        for (const x of irmaos) x.classList.toggle('mostrar', aberto);
      });
    }
    this._sincronizarCaixas(g);
  }

  _faixaEscala(t, camada) {
    let min = 0, max = 0, c = camada;
    while (c) {
      if (c.escala_min) min = min ? Math.min(min, c.escala_min) : c.escala_min;
      if (c.escala_max) max = Math.max(max, c.escala_max);
      c = t._porId.get(c.pai);
    }
    return { min, max };
  }

  _sincronizarCaixas(g) {
    for (const caixa of $$('.arvore input', g.corpo)) {
      const id = +caixa.dataset.id;
      // a mesma fonte pode aparecer em mais de um subtópico (ex.: planos do espaço aéreo): a que contém este item
      const f = g.fontes.find((x) => x.tema.chave === caixa.dataset.tema && (x.folhas.has(id) || x.nos?.has?.(id)))
        || g.fontes.find((x) => x.tema.chave === caixa.dataset.tema);
      const folhas = this._folhasSob(f.tema, +caixa.dataset.id).filter((id) => f.folhas.has(id));
      const marcadas = folhas.filter((id) => f.sel.has(id)).length;
      caixa.checked = marcadas > 0 && marcadas === folhas.length;
      caixa.indeterminate = marcadas > 0 && marcadas < folhas.length;
    }
    for (const sub of g.corpo.querySelectorAll('.compartimento')) if (sub._chave) sub._chave.checked = !!sub.querySelector('ul.arvore input:checked, .sub-extra .item-marcacao input:checked');
    this._atualizarConta(g);
  }

  /**
   * Itens do projeto, contados como aparecem no painel (1.45): cada camada final da lista e cada opção própria do
   * projeto; títulos e subtítulos (que só ligam e desligam os seus itens) não contam.
   */
  _itensDoPainel(g) {
    const itens = [];
    for (const lab of g.corpo.querySelectorAll('label')) {
      const inp = lab.querySelector(':scope input[type=checkbox], :scope > span > input[type=checkbox]');
      if (!inp || lab.classList.contains('titulo-sub')) continue;
      const li = lab.closest('li');
      if (lab.closest('.arvore')) { if (li?.classList.contains('no-folha')) itens.push(inp); continue; }
      const prox = lab.nextElementSibling;
      const titulo = lab.classList.contains('linha-chave') && !lab.classList.contains('dren-sub-linha') && prox
        && (prox.classList.contains('dren-sub-linha') || prox.classList.contains('item-marcacao'));
      if (!titulo) itens.push(inp);
    }
    return itens;
  }

  /**
   * 1.69: o interruptor do projeto acompanha os seus itens — liga quando algum item é marcado e volta a desligar
   * quando o último é desmarcado (antes ficava ligado sem nada marcado). Cada item continua valendo só por si.
   */
  _aoMudarCorpo(g) {
    this._atualizarConta(g);
    if (this._desligando) return;
    clearTimeout(g._tReflexo);
    g._tReflexo = setTimeout(() => {
      if (this._desligando || !g.corpo.querySelector('input[type=checkbox]')) return;
      // o interruptor de cada subtítulo acompanha os seus itens (inclusive as opções próprias, como Prédios e Condomínios)
      for (const sub of g.corpo.querySelectorAll('.compartimento')) if (sub._chave) sub._chave.checked = [...sub.querySelectorAll('input[type=checkbox]:checked')].some((x) => x !== sub._chave);
      const algum = [...g.corpo.querySelectorAll('input[type=checkbox]:checked')].some((x) => !x.closest('.titulo-sub'));
      if (algum && !g.ligado) this.ligar(g.chave, true);
      else if (!algum && g.ligado) this.ligar(g.chave, false);
    }, 30);
  }

  /** Desligar o projeto pelo interruptor desmarca todos os itens dele (nada fica marcado com o projeto desligado). */
  _desmarcarTudo(g) {
    this._desligando = true;
    try {
      for (const f of g.fontes) f.sel.clear();
      for (const inp of g.corpo.querySelectorAll('input[type=checkbox]:checked')) {
        inp.checked = false;
        if (!inp.dataset.id) inp.dispatchEvent(new Event('change', { bubbles: true })); // opções próprias do projeto
      }
      if (g.corpo.dataset.pronto) this._sincronizarCaixas(g);
    } finally { this._desligando = false; }
  }

  _atualizarConta(g) {
    if (!g.conta) return;
    g.no.classList.toggle('ligado', g.ligado && !g.consulta);
    if (!g.corpo?.dataset.pronto) { g.conta.textContent = ''; return; }
    const itens = this._itensDoPainel(g);
    if (!itens.length) { g.conta.textContent = ''; return; }
    const marcados = itens.filter((i) => i.checked).length;
    g.conta.textContent = g.ligado && marcados ? `${marcados}/${itens.length}` : `${itens.length}`;
  }

  /** Monta o corpo de todos os projetos (escondido) para a contagem dos itens ficar certa desde a abertura. */
  async montarTodos() {
    for (const g of this.grupos) {
      if (!g.corpo.dataset.pronto) {
        try { await this._montarCorpo(g, g.corpo); } catch { /* um projeto com erro não impede os outros */ }
        g.corpo.dataset.pronto = '1';
        g.corpo.addEventListener('change', () => this._aoMudarCorpo(g));
      }
      this._atualizarConta(g);
    }
    setTimeout(() => this.grupos.forEach((g) => this._atualizarConta(g)), 4000); // painéis que terminam depois (Trânsito)
  }

  _filtrar(texto) {
    const q = semAcento(texto);
    for (const no of $$('.tema', this.raiz)) no.hidden = q && !no.dataset.texto.includes(q);
  }

  async _alternarLegenda(g, caixa) {
    caixa.hidden = !caixa.hidden;
    if (caixa.hidden) return;
    caixa.textContent = 'Carregando legenda…';
    const partes = [];
    for (const f of g.fontes) {
      const e = this.porTema.get(f.tema.chave);
      if (!e.legenda) {
        try { e.legenda = await pedirJSON(`${f.tema.url}/legend`, { parametros: { f: 'json' } }); }
        catch (erro) { partes.push(el('p', { class: 'nota' }, `${f.sub || f.tema.titulo}: legenda indisponível (${erro.message}).`)); continue; }
      }
      for (const l of (e.legenda.layers || []).filter((x) => f.sel.has(x.layerId))) {
        partes.push(el('div', { class: 'legenda-camada' }, el('strong', {}, l.layerName),
          (l.legend || []).map((s) => el('div', { class: 'legenda-item' },
            el('img', { src: `data:${s.contentType};base64,${s.imageData}`, alt: '', width: s.width, height: s.height }),
            el('span', {}, s.label || ((l.legend || []).length > 1 ? l.layerName : '')))))); // símbolo único: o nome já está no título
      }
    }
    caixa.textContent = '';
    if (!partes.length) caixa.textContent = 'Marque ao menos uma camada para ver a legenda.';
    else caixa.append(...partes);
  }

  // ----------------------------------------------------------------- ações
  _marcar(g, f, camada, marcado) {
    for (const id of [...this._folhasSob(f.tema, camada.id), ...(f.juntar?.[camada.id] || [])]) if (f.folhas.has(id)) marcado ? f.sel.add(id) : f.sel.delete(id);
    if (!g.consulta && marcado && !g.ligado) { g.ligado = true; g.liga.checked = true; this._aoLigar(g, true); }
    this._sincronizarCaixas(g);
    this._aplicarGrupo(g, true);
    this.aoMudar();
  }

  ligar(chave, ligado) {
    const g = this.grupo(chave);
    if (!g) return;
    if (g.chave === 'base') { g.ligado = ligado; g.liga.checked = ligado; this._aoLigar(g, ligado); this.aoMudar(); return; }
    if (g.consulta) return;
    // Zonas Eleitorais e Conselho Tutelar: um mapa de eleição de cada vez.
    if (ligado && g.proprio && !g.independente) for (const o of this.grupos) if (o !== g && o.proprio && !o.independente && o.ligado) { o.ligado = false; o.liga.checked = false; this._aoLigar(o, false); }
    g.ligado = ligado;
    // 1.43.1: ligar o projeto não marca nada sozinho (antes marcava o padrão do portal ou tudo): só o que a pessoa marcar.
    // Energia: ligar o PROJETO sem nada marcado traz postes e iluminação (pedido do titular); marcar um item liga só ele.
    if (ligado && g.chave === 'energia' && g.fontes.every((f) => !f.sel.size)) for (const f of g.fontes) for (const id of [1, 4]) if (f.folhas.has(id)) f.sel.add(id);
    g.liga.checked = ligado;
    if (g.corpo.dataset.pronto) this._sincronizarCaixas(g); else this._atualizarConta(g);
    this._aoLigar(g, ligado);
    this._aplicarGrupo(g, false);
    this.aoMudar();
  }

  /** Avisa os conteúdos especiais (Zonas Eleitorais, Edificações) que o projeto foi ligado ou desligado. */
  _aoLigar(g, ligado) { this.especiais[`${g.especial}Ligar`]?.(ligado, g); }

  restaurar(chave) {
    const g = this.grupo(chave);
    for (const f of g.fontes) f.sel = new Set(f.padrao);
    this._sincronizarCaixas(g);
    this._aplicarGrupo(g, true);
    this.aoMudar();
  }

  opacidade(chave, valor) {
    const g = this.grupo(chave);
    g.opacidade = valor;
    for (const f of g.fontes) {
      const e = this.porTema.get(f.tema.chave);
      e.opacidade = valor;
      if (e.camada) e.camada.alpha = valor;
    }
    this.globo.redesenhar();
  }

  _aplicarGrupo(g, adiar) {
    for (const f of g.fontes) (adiar ? this._redesenhar : this._aplicar.bind(this))(f.tema.chave);
    // 1.60: uma aplicação só por lote de mudanças (várias chamadas ao mesmo tempo se atropelavam e sobravam marcadores)
    if (g.marcadores) {
      clearTimeout(this._tMarc);
      this._tMarc = setTimeout(() => { this._filaMarc = (this._filaMarc || Promise.resolve()).then(() => this._aplicarMarcadores(g)).catch(() => {}); }, 150);
    }
  }

  /** Camadas de um serviço que vão no desenho: as marcadas em todos os projetos ligados (menos as de marcador). */
  _desenhadas(chave) {
    const ids = new Set();
    for (const g of this.grupos) {
      if (!g.ligado || g.consulta || g.proprio) continue;
      for (const f of g.fontes) {
        if (f.tema.chave !== chave) continue;
        for (const id of f.sel) {
          if (chave === 'Mapa_Energia' && id <= 4) continue; // postes e iluminação: desenho 3D (energia3d.js)
          if ((chave === 'Mapa_Edificios' && id === 7) || (chave === 'Mapa_MeioAmbiente' && id === 14)) continue; // versão 2016-2025 (geo360.js)
          if (!(g.marcadores && this.servicos?.ehMarcador(chave, id))) ids.add(id);
        }
      }
    }
    return ids;
  }

  async _aplicarMarcadores(g) {
    if (!this.servicos) return;
    // 1.60: o mesmo serviço pode estar em vários subtópicos e projetos (Educação, Saúde, Outros, Comércio…): os
    // marcadores de cada serviço são a soma do que está marcado em todos os projetos de marcadores ligados.
    const temas = new Map(g.fontes.map((f) => [f.tema.chave, f.tema]));
    for (const [chave, tema] of temas) {
      let ids = [];
      for (const o of this.grupos) if (o.marcadores && o.ligado) for (const f of o.fontes) if (f.tema.chave === chave) ids.push(...f.sel);
      ids = [...new Set(ids)];
      await this.servicos.definir(tema, ids);
      this._redesenhar(chave); // as que não são pontos seguem como imagem
    }
  }

  _aplicar(chave) {
    const e = this.porTema.get(chave), t = e.tema;
    if ((chave === 'Mapa_Edificios' || chave === 'Mapa_MeioAmbiente') && this.geo360) {
      const sel = (k, tema, id) => { const g = this.grupos.find((x) => x.chave === k); const f = g?.fontes.find((y) => y.tema.chave === tema); return !!(g?.ligado && f?.sel.has(id)); };
      this.geo360.definirExterno({ planta: sel('edificacoes', 'Mapa_Edificios', 7), risco: sel('meio', 'Mapa_MeioAmbiente', 14) });
    }
    if (chave === 'Mapa_Energia' && this.energia3d) {
      const g = this.grupos.find((x) => x.chave === 'energia');
      const sel = g?.ligado ? g.fontes.filter((x) => x.tema.chave === 'Mapa_Energia').flatMap((x) => [...x.sel]) : [];
      this.energia3d.definir({ postes: sel.includes(4), luz: sel.includes(1) || sel.includes(3) });
    }
    if (t.somente_consulta) return;
    if (e.camada) { this.globo.removerTema(e.camada); e.camada = null; }
    if (e.camadaPisca) { this.globo.removerTema(e.camadaPisca); e.camadaPisca = null; clearInterval(e.tPisca); }
    const ids = this._desenhadas(chave);
    // 1.58: itens intermitentes (patrimônio histórico: classificação da área, área interna pública, imóveis e área
    // pública municipal) numa camada à parte, que aparece e some a cada 0,7 s
    const PISCA = { Mapa_PatrimonioHistorico: [0, 1, 2, 4] };
    const piscam = [...ids].filter((id) => (PISCA[chave] || []).includes(id)).sort((a, b) => a - b);
    for (const id of piscam) ids.delete(id);
    if (piscam.length && temServico(t.chave)) {
      e.camadaPisca = this.globo.adicionarTema(new ProvedorTema({ servico: t.chave, camadas: piscam, retangulo: this.globo.ret, credito: `${t.titulo}: Prefeitura de Goiânia (Mapa Fácil) · banco local` }), e.opacidade);
      e.tPisca = setInterval(() => { if (document.hidden) return; if (e.camadaPisca) { e.camadaPisca.show = !e.camadaPisca.show; this.globo.cena.requestRender(); } }, 1000);
    }
    if (ids.size) {
      const lista = [...ids].sort((a, b) => a - b);
      const credito = `${t.titulo}: Prefeitura de Goiânia (Mapa Fácil)`;
      // Banco local: o tema é desenhado dos dados guardados no site; sem eles, a imagem vem do servidor municipal.
      const provedor = temServico(t.chave)
        ? new ProvedorTema({ servico: t.chave, camadas: lista, retangulo: this.globo.ret, credito: `${credito} · banco local` })
        : imagemLocal(t.chave) || provedorExport(t.url, { camadas: lista, retangulo: this.globo.ret, credito });
      provedor.errorEvent.addEventListener((erro) => {
        if (!erro.cancelado && erro.timesRetried < 2) erro.retry = true; // falha passageira: tenta de novo
        if (erro.cancelado) return; // bloco cancelado: pedido de novo, não é falha
        if (erro.timesRetried >= 2 && !e.avisou) {
          e.avisou = true;
          aviso(`"${t.titulo}": parte da imagem não carregou. Aproxime ou afaste o mapa para tentar de novo.`, 'alerta');
        }
      });
      e.camada = this.globo.adicionarTema(provedor, e.opacidade);
    }
  }

  /** Esmaece as camadas que não são desenhadas na escala atual. */
  atualizarEscala() {
    const escala = this.globo.escala();
    if (!escala) return;
    for (const li of $$('.no-folha', this.raiz)) {
      const min = +li.dataset.min, max = +li.dataset.max;
      li.classList.toggle('fora-escala', (min > 0 && escala > min) || (max > 0 && escala < max));
    }
  }

  // -------------------------------------------------------------- consulta
  /** Serviços com desenho ligado: [{tema, ids}] — usados pelo "identificar". */
  ativos() {
    return this.temas.filter((t) => !t.somente_consulta).map((t) => ({ tema: t, ids: [...this._desenhadas(t.chave)] }))
      .filter((a) => a.ids.length);
  }

  /** Camadas da Base Cadastral a consultar em cada clique. */
  consultaBase() {
    for (const g of this.grupos) for (const f of g.fontes) if (f.tema.somente_consulta) return { tema: f.tema, ids: idsDaFicha() };
    return null;
  }

  // ------------------------------------------------------------------ link
  serializar() {
    return this.grupos.filter((g) => g.ligado && !g.consulta)
      .map((g) => `${g.chave}:${g.fontes.map((f) => `${f.tema.chave}=${[...f.sel].join('.')}`).join(';')}`).join('|');
  }

  restaurarDe(texto) {
    for (const parte of String(texto || '').split('|').filter(Boolean)) {
      const [chave, resto = ''] = parte.split(':');
      if (resto.includes('=')) {
        const g = this.grupo(chave);
        if (!g || g.consulta) continue;
        for (const pedaco of resto.split(';')) {
          const [tema, ids = ''] = pedaco.split('=');
          const f = g.fontes.find((x) => x.tema.chave === tema);
          if (f) f.sel = new Set(ids.split('.').map(Number).filter((id) => f.folhas.has(id)));
        }
        this.ligar(chave, true);
      } else {
        // Link antigo (serviço:camadas): liga os projetos que contêm essas camadas.
        const ids = resto.split('.').map(Number);
        for (const g of this.grupos) {
          const f = g.fontes.find((x) => x.tema.chave === chave);
          if (!f || g.consulta) continue;
          const validos = ids.filter((id) => f.folhas.has(id));
          if (!validos.length) continue;
          f.sel = new Set(validos);
          this.ligar(g.chave, true);
        }
      }
    }
  }
}
