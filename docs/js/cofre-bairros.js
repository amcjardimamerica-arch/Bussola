// Dados de pessoas dos bairros da Associação: ficam em data/bairros/pessoas.cofre, cifrados (scripts/cofre_gravar.py).
// Com o cofre aberto, voltam às mesmas colunas e tabelas do levantamento, só na memória; com ele fechado, as colunas ficam vazias.
import { CFG } from './config.js';
import { cofreAberto } from './banco.js';
import { abrirArquivo, codigoCadastrado } from './cofre-chave.js';

let _pessoas = null;
async function ler() {
  const [codigo, r] = await Promise.all([codigoCadastrado(), fetch(`${CFG.dados}bairros/pessoas.cofre`)]);
  if (!codigo || !r.ok) throw new Error('sem arquivo do cofre');
  return abrirArquivo(new Uint8Array(await r.arrayBuffer()), codigo);
}

/** true quando os dados já estão como o cofre pede (abertos ou fechados). Leitura que falhou vale por ESPERA e depois é refeita. */
const ESPERA = 15000;
export const pessoasEmDia = (d) => (d._cofreVisto || false) === cofreAberto() && !(d._cofreRefazer && cofreAberto() && Date.now() > d._cofreRefazer);

let _fila = Promise.resolve();
/** Junta (cofre aberto) ou retira (cofre fechado) os dados de pessoas, um pedido por vez. d: núcleo e detalhes já unidos. Devolve true se mudou algo. */
export function juntarPessoas(d) {
  _fila = _fila.then(() => (pessoasEmDia(d) ? false : aplicar(d)), () => false);
  return _fila;
}

async function aplicar(d) {
  const abrir = cofreAberto();
  if (abrir && !_pessoas) _pessoas = ler().catch((e) => { console.warn('cofre dos bairros:', e.message); return null; });
  const p = await _pessoas;
  d._cofreVisto = abrir;
  d._cofreRefazer = abrir && !p ? Date.now() + ESPERA : 0;
  if (!abrir || !p) _pessoas = null;
  if (!p) return false;
  if (p.gerado_em !== d.gerado_em) { console.warn('cofre dos bairros: dados de outra importação', p.gerado_em, d.gerado_em); return false; }
  const por = (v, colunas, campos) => { for (const [c, x] of Object.entries(campos)) {
    const k = colunas.indexOf(c); if (k < 0) continue;
    if (abrir) { v._aberto ||= {}; if (!(c in v._aberto)) v._aberto[c] = v[k] ?? null; v[k] = x; } else if (v._aberto) v[k] = v._aberto[c] ?? null;
  } };
  for (const [i, campos] of Object.entries(p.lotes)) if (d.lotes[i]?.v) por(d.lotes[i].v, d.colunas_lote, campos);
  for (const t of new Set([d.empresas, d.empresas_ensino, d.empresas_sem_lote])) {
    if (!t?.linhas) continue;
    const k = t.colunas.indexOf('CNPJ');
    for (const e of t.linhas) { const v = e.v || e, g = p.empresas[v[k]]; if (g) por(v, t.colunas, g); }
  }
  for (const [i, us] of Object.entries(p.unidades)) for (const [j, x] of Object.entries(us)) {
    const u = d.unidades?.por_lote?.[i]?.[j]; if (u) por(u, d.unidades.colunas, { Empresas: x });
  }
  return true;
}
