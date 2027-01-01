"""Segmento e especialidade de cada lote com comércio e religião de cada templo (Jardim América e Nova Suíça).

Gera docs/data/associacao/segmentos.json, usado pelos filtros do painel da Associação (docs/js/mural.js).
Rode sempre que levantamento-nucleo.json ou levantamento-detalhes.json mudar:

    python scripts/segmentos_associacao.py
"""
from __future__ import annotations

import json
import re
from pathlib import Path

from segmentos_tipos import S, sa, tipos

DADOS = Path(__file__).resolve().parent.parent / 'docs' / 'data'
SAIDA = DADOS / 'associacao' / 'segmentos.json'
ordem=['Alimentação','Mercados e bebidas','Saúde','Beleza','Moda e presentes','Casa e construção','Veículos','Animais','Educação','Esporte e lazer','Tecnologia','Serviços','Direito e finanças','Imóveis','Turismo e eventos','Publicidade e gráfica','Indústria, atacado e agro','Entidades']
REL=[('Evangélica',[('Assembleia de Deus',r'assembl\w*|a de deus|coimadesgo'),('Batista',r'(?:igreja|comunidade|convencao|missao|primeira)(?: \w+)? batista'),('Presbiteriana',r'presbiter\w*'),('Luterana',r'luteran\w*'),('Universal do Reino de Deus',r'universal'),('Adventista',r'adventista'),('Congregação Cristã',r'congregacao crista'),('Internacional da Graça',r'internacional da graca|igreja da graca'),('Outras evangélicas',r'igreja|evangelic\w*|cristao\w*|cristo|crista|ministerio\w*|pastor\w*|church|apostolic\w*|nazareno|metodista|quadrangular|templo|comunidade das nacoes|comunidade|missao|missoes|missionari\w*|gospel|biblic\w*|deus')]),
 ('Católica',[('Católica',r'catolic\w*|paroquia\w*|arquidioces\w*|diocese\w*|nossa senhora|santuario|capela|irmas|congregacao das|shalom|sagrad\w*|mitra|franciscan\w*')]),
 ('Espírita',[('Espírita',r'espirit\w*|fraternal o nazareno|kardec\w*|chico xavier|espiritualista')]),
 ('Umbanda, Candomblé e Ifá',[('Umbanda, Candomblé e Ifá',r'umband\w*|candomble\w*|terreiro|orixa\w*|ile axe|axe|ifa')]),
 ('Testemunhas de Jeová',[('Testemunhas de Jeová',r'testemunha\w* (?:crista\w* )?de jeova|torre de vigia|salao do reino')]),
 ('Outras',[('Mórmon',r'ultimos dias|mormo\w*'),('Budista e oriental',r'budis\w*|seicho|messianic\w*|zen|mita'),('Gnóstica, maçônica e outras',r'gnostic\w*|maconic\w*|loja legislativa|grande oriente|rosacruz')]),
 ('A classificar',[('A classificar','')])]

esp, ide = [], {}
for i, s in enumerate(ordem):
    for e, _, _ in dict(S)[s]:
        ide[(s, e)] = len(esp); esp.append([i, e])
segs = ordem + [r for r, _ in REL]
for i, (r, l) in enumerate(REL):
    for e, _ in l:
        ide[('R' + r, e)] = len(esp); esp.append([len(ordem) + i, e])
RX=[(r,e,re.compile(r'\b(?:'+x+r')\b')) for r in('Católica','Espírita','Umbanda, Candomblé e Ifá','Testemunhas de Jeová','Outras','Evangélica') for e,x in dict(REL)[r]]
def relig(nome,sub):
    n=sa(nome)
    if 'luz para os povos' in n: return ide[('REvangélica','Outras evangélicas')]
    if 'baha' in n: return ide[('ROutras','Gnóstica, maçônica e outras')]
    for r,e,x in RX:
        if x.search(n): return ide[('R'+r,e)]
    if sub=='Evangélica': return ide[('REvangélica','Outras evangélicas')]
    if sub=='Espírita': return ide[('REspírita','Espírita')]
    return ide[('RA classificar','A classificar')]
relx=re.compile(r'igreja|assembleia|ministerio|centro espirit|comunidade|paroquia|templo|\bcrist(?:o|a|ao|aos)\b|evangel|grupo fraternal|batista|presbit|espirit|salao do reino|maconi|loja ')


def gerar() -> dict:
    d = json.loads((DADOS / 'levantamento-nucleo.json').read_text(encoding='utf-8'))
    det = json.loads((DADOS / 'levantamento-detalhes.json').read_text(encoding='utf-8'))
    lotes, cl = d['lotes'], d['colunas_lote']
    marcas: dict[int, set] = {}
    nomes: dict[int, list] = {}
    cols = {c: i for i, c in enumerate(det['empresas']['colunas'])}
    for r in det['empresas']['linhas']:
        li, v = r.get('lote'), r['v']
        if li is None:
            continue
        nome = ' '.join(str(v[cols[c]] or '') for c in ('Nome fantasia', 'Razão social') if c in cols)
        cnae = str(v[cols['CNAE principal']]).zfill(7)
        if cnae == '9491000':
            nomes.setdefault(li, []).append(nome)
        else:
            marcas.setdefault(li, set()).update(ide[x] for x in tipos(cnae, nome))
    google: dict[int, list] = {}
    for g in det['google']['linhas']:
        if re.search('church|worship', g['v'][3] or ''):
            google.setdefault(g.get('lote'), []).append(g['v'][1])
    for i, l in enumerate(lotes):
        if l['f'] != 'Religioso':
            continue
        v = lambda c: str(det['lotes_v'][i][cl.index(c)] or '') if c in cl else ''  # contatos podem estar só no cofre
        todos = re.split(r'[;/]', v('Nomes no levantamento')) + v('Contatos do levantamento').split(';') + google.get(i, [])
        cand = nomes.get(i, []) + [t for t in todos if relx.search(sa(t))]
        marcas.setdefault(i, set()).add(relig(' '.join(cand), v('Subtipo')))
    saida: dict[str, set] = {}
    for i, m in marcas.items():
        l = lotes[i]
        saida.setdefault(f"{l['b']}|{l['q']}|{l['l']}", set()).update(m)
    postes = json.loads((DADOS / 'postes.json').read_text(encoding='utf-8'))['postes']
    return {'nota': 'Gerado por scripts/segmentos_associacao.py', 'segmentos': segs, 'comerciais': len(ordem), 'especialidades': esp,
            'postes': len(postes), 'lotes': {k: sorted(m) for k, m in sorted(saida.items())}}


if __name__ == '__main__':
    r = gerar()
    SAIDA.write_text(json.dumps(r, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(len(r['lotes']), 'lotes;', len(r['especialidades']), 'especialidades;', SAIDA.stat().st_size, 'bytes')
