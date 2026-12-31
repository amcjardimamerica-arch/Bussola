// Banco leve (1.96.0) x completo: as mesmas feições, geometrias e valores, em pontos espalhados pela cidade.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const docs = path.resolve(process.argv[2]);
globalThis.window = globalThis;
const N = await import(pathToFileURL(path.join(docs, 'js/banco-nucleo.js')));
const man = JSON.parse(await readFile(path.join(docs, 'banco/manifesto.json'), 'utf8'));
const lidos = [];
N.configurar({ raiz: './', buscar: async (u) => { u = u.slice(2); lidos.push(u); try { return new Response(await readFile(path.join(docs, 'banco', u))); } catch { return new Response('', { status: 404 }); } }, manifesto: man });
const PONTOS = [[-49.2817, -16.7047], [-49.255, -16.68], [-49.33, -16.64], [-49.21, -16.75]];
const erros = []; let comparadas = 0, camadas = 0;
for (const [S, serv] of Object.entries(man.servicos)) for (const [id, c] of Object.entries(serv.camadas)) {
  if (!c.leve) continue;
  camadas++; const campos = c.leve;
  for (const [lon, lat] of PONTOS) for (const lado of [0.004, 0.09]) {
    if (lado > 0.01 && (c.zv == null || lon !== PONTOS[0][0])) continue;
    const cx = [lon - lado, lat - lado, lon + lado, lat + lado], consulta = { geometry: cx.join(','), geometryType: 'esriGeometryEnvelope', inSR: '4326', outSR: '4326', outFields: campos.join(',') || c.oid, where: '1=1' };
    const ler = async () => ({ d: await N.feicoesParaDesenho(S, id, cx, campos), q: await N.consultar(S, id, consulta) });
    lidos.length = 0; const a = await ler(); const leu = lidos.some((u) => u.startsWith('leve/')), cheio = lidos.some((u) => u.startsWith('dados/'));
    delete c.leve; const b = await ler(); c.leve = campos;
    if (JSON.stringify(a.d) !== JSON.stringify(b.d) || JSON.stringify(a.q.features) !== JSON.stringify(b.q.features)) erros.push(`${S}/${id} ${lon},${lat} ${lado}`);
    if (cheio && c.leve.length && leu) erros.push(`${S}/${id}: leu também o completo`);
    comparadas += a.d?.n || 0;
  }
}
console.log(JSON.stringify({ camadas, comparadas, erros }));
