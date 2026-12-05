# Orientações para implantar — pacote de pendências da versão 1.67.0

Base: repositório `amcjardimamerica-arch/Bussola`, ramo `main`, commit `fe129cdab9aaa93572c53f4d7511cee1cbaec49d` (VERSAO 1.67.0).

Este pacote traz **somente arquivos novos de dados**, na pasta `dados/`. Nenhum arquivo do sistema (js, css, html, testes) foi alterado nem incluído. As mudanças de código que os dados pedem estão descritas em texto no fim deste arquivo.

Todas as coordenadas estão em graus decimais, WGS84, na ordem longitude, latitude. Todos os arquivos estão em UTF-8. Todo registro traz o campo `fonte`. Consulta às fontes: 05/12/2026 (exceto onde indicado).

## Resumo

| Arquivo | Registros | Situação |
|---|---|---|
| `unidades_territoriais.geojson` | 2.988 | completo |
| `unidades_territoriais_camada.json` | 1 (definição da camada) | completo |
| `areas_publicas_classificacao.json` | 8.436 | completo; 19 ficaram com imagem inconclusiva |
| `parques_faltantes.geojson` | 97 | completo |
| `vazios_urbanos_excluir.json` | 6.186 | completo (por sobreposição de cadastro) |
| `escolas_particulares.json` | 491 | em parte: 330 com coordenada, 161 sem |
| `saude_particular.json` | 4.523 | em parte: base de 11/06/2025; 174 sem coordenada |
| `empresas_cnpj.json` | 813.206 | completo, cidade inteira |
| `empresas_qsa.json` | 748.054 | completo, cidade inteira |
| `linhas_horarios.json` | 275 | em parte: quadro de frequência, não horário minuto a minuto; 10 linhas sem quadro |
| `corredores_trechos.json` | 7 | em parte: extremos com coordenada, sem o traçado |
| `esporte.json` | 462 | em parte: muitos sem nome ou endereço na fonte |

A conferência em tela (Parte B) foi feita no site publicado, que já está na **versão 1.69.0**: 11 itens conformes, 2 com diferença (versão e nome de rua aparecendo a 5,13 km) e 1 quase conforme (números prediais duplos no limite do lote). Detalhes em `conferencia-em-tela.md` e prints em `prints/`, na raiz do pacote.

## Parte A

### 1. `unidades_territoriais.geojson` e `unidades_territoriais_camada.json`

- Camada 3 de `Mapa_Simplifica_Goiania_UsoDoSolo`. 2.988 feições, igual ao total do servidor (`returnCountOnly`). Todas com geometria e com todos os campos.
- O `MapServer/3/query` recusa a consulta ("Requested operation is not supported"). Os dados foram baixados pelo `FeatureServer/3/query` do mesmo serviço, que aceita. É a mesma camada.
- Siglas: AOS 2.038, APP 710, AEIS III 109, AA 50, UUS 28, IVE 22, AEBT 20, ADD 7, APA 4.
- Nenhum campo foi suprimido: `created_us` e `last_edite` vêm como no servidor.
- `unidades_territoriais_camada.json` é o JSON do `MapServer/3`, com o desenho (`drawingInfo`): símbolo único, preenchimento RGB 252,236,204 e contorno RGB 110,110,110 de 0,4.

### 2. `areas_publicas_classificacao.json`

- Uma linha para cada uma das 8.436 áreas da camada 4 de `Feature_Base` (total conferido com `returnCountOnly`). A chave é `objectid`.
- Resultado: **3.865 verde, 763 equipamento, 3.808 outro**. Decididas pelo cadastro: 7.579. Decididas por imagem: 857.
- Campos: objectid, lon, lat (ponto dentro da área), nm_destin, nm_grupo_d, nm_uso, classe, esfera, servico, nome, como_decidiu, observacao, fonte.
- Como foi decidido:
  1. O cadastro tem a destinação (`nm_destin`) e o uso atual (`nm_uso`). Quando os dois diferem, vale o **uso atual**, e a observação diz qual é. Exemplo: destinação "Praça" com uso "Invasão" virou "outro".
  2. "equipamento" pelo cadastro só quando há área edificada registrada ou quando um equipamento conhecido cai dentro do contorno (escolas municipais e estaduais, unidades de saúde, equipamentos do Geo360 e CNES público). Nesse caso o campo `nome` vem preenchido (439 áreas).
  3. Toda área com destinação de serviço, mas **sem área edificada e sem equipamento conhecido dentro**, foi olhada uma a uma em imagem de satélite (876 áreas). A maioria é lote vazio: prédio visível em 63; campo ou quadra aberta em 52 (classe verde); lote vazio, mata, casas ou obra em 742 (classe outro).
  4. `esfera` vem do campo `cd_tipo` do cadastro (municipal, estadual, federal, particular) ou do cadastro do equipamento encontrado dentro.
- O que ficou incompleto:
  - 19 áreas com imagem inconclusiva ou sem imagem: mantido o que diz o cadastro, com a observação "imagem inconclusiva".
  - A imagem é a Esri World Imagery, sem data informada por ponto. Obra recente pode não aparecer.
  - As áreas verdes e as "outro" não foram olhadas em imagem: ficaram pelo cadastro.
  - `nome` em branco em 324 equipamentos: o cadastro não traz o nome.
  - Áreas "outro" com área edificada no cadastro, mas sem serviço identificado, ficaram como "outro" com observação.

### 2b. `parques_faltantes.geojson`

- 97 contornos de parques, bosques, reservas e morros que **não estão, ou estão só em parte**, na camada Área Pública: 48 ausentes (menos de 10% cobertos) e 49 parciais (de 10% a 90%).
- Origem: camada 11 (Parque, 53 feições) e camada 12 (Unidade de Conservação, 224 feições) de `Mapa_MeioAmbiente`. A camada 12 foi acrescentada porque tem parques que a 11 não tem (Jardim Botânico, Bosque Macambira, Morro do Mendanha e outros). Repetidos entre as duas foram retirados.
- Campos: nome, tipo, fracao_coberta_pela_area_publica, situacao (ausente ou parcial), situacao_no_cadastro_de_parques (só na camada 11: implantado, a implantar, invadido), camada_origem, objectid_origem, fonte.
- **Parque Vaca Brava**: hoje ele ESTÁ na camada Área Pública do portal (objectid 213758), por isso não entrou neste arquivo. Ele não aparece como verde no sistema porque o cadastro traz destinação "LOTE" e uso "PARQUE", e o sistema olha só a destinação. O arquivo de classificação já o marca como verde. Há 218 áreas nessa mesma situação. Ver a mudança de código 1, abaixo.
- Atenção: parte dos parques da camada 11 está "a implantar" ou "totalmente invadido" no próprio cadastro. O campo `situacao_no_cadastro_de_parques` diz isso.

### 3. `vazios_urbanos_excluir.json`

- 6.186 registros da camada Vazios Urbanos (de 104.762) com metade ou mais da área em cima de área pública: 3.287 sobre área verde ou parque, 254 sobre equipamento público, 2.645 sobre outra área pública.
- Campos: objectid, id, lon, lat, motivo, classe_da_area_publica, objectid_area_publica, fracao_sobreposta, como_decidiu, fonte.
- **Chave**: `objectid` é o `ESRI_OID` da cópia que está no banco do sistema nesse commit (é a chave que o banco usa para essa camada). O `ESRI_OID` muda a cada extração, então o arquivo traz também o campo `id` da Prefeitura, que é estável. Se o banco for extraído de novo, case pelo `id`.
- O portal hoje devolve 104.715 registros nessa camada; o banco do commit tem 104.762. A sobreposição foi feita com os 104.762 do banco, que é o que o sistema mostra.
- `como_decidiu` é sempre "cadastro" (sobreposição de contornos). Nenhum vazio foi olhado em imagem.
- O campo `classe_da_area_publica` permite escolher: quem quiser tirar só praças e parques usa "verde"; "outro" inclui lotes públicos que de fato estão vazios.
- Não entraram: vazios com menos de 50% de sobreposição (15 têm entre 10% e 50%).

### 4. `escolas_particulares.json`

- 491 escolas da rede privada de Goiânia: as 450 do Censo Escolar 2024 mais 41 que só aparecem no Catálogo de Escolas do INEP (mais recente).
- Campos: codigo_inep, nome, endereco, bairro, cep, lon, lat, origem_da_coordenada, tipo, etapas, situacao, cnpj_escola, telefone, porte, endereco_no_catalogo, restricao_de_atendimento, outras_ofertas, conveniada_poder_publico, fonte, data.
- Coordenadas: **330 com lon e lat** (277 do Catálogo de Escolas do INEP e 53 de escola com nome idêntico no Mapa Fácil). **161 continuam em branco**: o próprio Catálogo não traz coordenada para elas. Nada foi estimado pelo endereço.
- O Catálogo foi exportado para Goiás inteiro e filtrado por Goiânia (874 escolas, das quais 450 privadas).
- Ensino superior não entra (o Censo Escolar é da educação básica).

### 4b. `saude_particular.json`

- 4.523 estabelecimentos privados de saúde (natureza jurídica de empresa, pessoa física ou entidade sem fins lucrativos).
- Campos: cnes, nome, razao_social, cnpj, cnpj_mantenedora, endereco, bairro, cep, lon, lat, telefone, email, turno_atendimento, tipo_codigo, tipo, natureza_juridica_codigo, natureza, atende_sus, desativado_no_cnes, fonte, data.
- **Incompleto**:
  - A base aberta que consegui baixar é o arquivo `cnes_estabelecimentos.csv` do Ministério da Saúde com data de **11/06/2025**. A API do CNES não respondeu e a base mensal do CNES (outubro e setembro de 2026) caiu no meio do download ou devolveu erro 500 em todas as tentativas. Estabelecimentos abertos depois dessa data não estão aqui.
  - 174 registros sem coordenada na fonte (lon e lat em branco). Outros 2 têm, na própria fonte, coordenada fora de Goiânia (latitude -16,344); foram mantidos como estão.
  - 531 registros marcados como desativados no CNES foram mantidos, com o campo `desativado_no_cnes` verdadeiro.
  - Nada foi suprimido: o nome vem como no CNES, inclusive nos consultórios de pessoa física. Foram acrescentados razao_social, cnpj, cnpj_mantenedora, telefone, email e turno_atendimento.

### 5. `empresas_cnpj.json` e `empresas_qsa.json`: cidade inteira

- `empresas_cnpj.json` (360.9 MB): **813.206 estabelecimentos** com endereço em Goiânia (código de município 9373 da Receita), de todas as situações cadastrais: 362.031 baixadas, 332.706 ativas, 113.777 inaptas, 4.058 suspensas, 634 nulas. Jardim América e Nova Suíça estão incluídos de novo, porque o recorte é a cidade inteira.
- `empresas_qsa.json` (168.3 MB): **748.054 empresas** com quadro de sócios ou titular, somando 944.335 nomes. A chave é o `cnpj_basico` (8 primeiros dígitos), que vale para a matriz e as filiais.
- Formato dos dois arquivos, para caber no tamanho: um objeto com `fonte`, `campos` (os nomes das colunas, na ordem) e `registros` (uma lista por registro, um registro por linha). Cada registro termina com a fonte abreviada `RFB 2026-11`; a referência completa está no campo `fonte` do topo e no FONTES.md.
- Campos de `empresas_cnpj.json`: cnpj (14 dígitos), razao_social, nome_fantasia, logradouro, numero, complemento, bairro, cep, cnae_principal, cnae_descricao, situacao_cadastral, matriz_ou_filial, natureza_juridica, data_situacao_cadastral, motivo_situacao_cadastral, data_inicio_atividade, cnaes_secundarios, telefone_1, telefone_2, fax, email, situacao_especial, data_situacao_especial, capital_social, porte, qualificacao_do_responsavel, ente_federativo, fonte.
- Campos de `empresas_qsa.json`: cnpj_basico, razao_social, socios, fonte. Cada sócio: nome, qualificacao, tipo, cpf_ou_cnpj_como_publicado, data_de_entrada, codigo_do_pais, nome_do_representante_legal, cpf_do_representante_como_publicado, qualificacao_do_representante, faixa_etaria.
- **Nada foi suprimido.** Todos os campos vêm como a Receita publica, inclusive a razão social do empresário individual (que é o nome da pessoa e, em registros antigos, traz o CPF junto). O CPF dos sócios já vem mascarado pela própria Receita (`***123456**`); não existe versão aberta sem máscara.
- O empresário individual não tem sócio na Receita; no QSA ele entra com o titular.
- Sem coordenadas: a Receita não publica latitude e longitude. O endereço vem como a empresa declarou.

## Parte C

### 6. `linhas_horarios.json`

- 275 linhas, as mesmas de `docs/data/transporte/linhas_onibus.json` do commit. **265 com quadro**; 10 sem quadro no site (resposta 404): 147, 288, 298, 315, 316, 364, 714, 735, 736, 989.
- **O site da RMTC não publica horário minuto a minuto.** O que existe por linha é o "quadro de frequência": primeiro e último horário e o intervalo entre ônibus por faixa do dia, para dia útil, sábado e domingo/feriado. É isso que o arquivo traz, transcrito como está no site.
- Campos: linha, nome, nome_no_quadro, acessivel, dias (lista com dia, primeiro, ultimo e faixas de intervalo), observacoes (avisos e notas do quadro), quadro_modificado_no_site_em, situacao, fonte.
- **Atenção à data**: o campo `quadro_modificado_no_site_em` é a data que o servidor da RMTC informa para cada quadro. 180 dos quadros são de 2020. Use como referência, não como horário garantido.
- Em alguns quadros o próprio site tem letras acentuadas corrompidas; foram corrigidas só as palavras sem dúvida (Praça, Bíblia, após e semelhantes).

### 7. `corredores_trechos.json`

- 7 corredores: Universitário (Av. Universitária/Rua 10), T-63, 85, T-7, T-9, Eixo Anhanguera e BRT Norte-Sul.
- Campos: nome, vias, tipo (preferencial ou exclusivo), inicio e fim (descricao, lon, lat, fonte_da_coordenada), extensao_km, implantacao, situacao, observacao, fontes (lista) e fonte (a mesma lista em texto).
- **Incompleto**: não encontrei cadastro oficial com o traçado das faixas. Início e fim estão em texto, como as fontes descrevem, com a coordenada do ponto citado: terminais (Isidória, Bandeiras, Garavelo) pela camada de terminais do Mapa Fácil; praças e cruzamento (Praça Cívica, Praça da Bíblia, Praça Félix de Bulhões, T-9 com 85) pela busca de lugares do Google. O início do Corredor 85 (Parque Amazônia, Av. Uru) ficou sem coordenada. O arquivo traz os extremos, não a linha do trajeto.
- T-7 e T-9: as fontes divergem sobre o que está de fato implantado. O arquivo registra a divergência no campo `situacao`.
- Eixo Anhanguera e BRT: início e fim em branco.
- Avenida Assis Chateaubriand aparece nas notícias junto da T-7; ficou no registro da T-7.

### 8. `esporte.json`

- 462 pontos: 174 de "área pública de lazer ou playground", 140 de "área pública com destinação esportiva", 53 de "parque ou bosque", 46 de "instalação esportiva de grande equipamento", 45 de "área pública com campo ou quadra visível em imagem", 4 de "academia ao ar livre".
- Campos: nome, endereco, bairro, lon, lat, tipo, grupo, situacao_da_conferencia, observacao, fonte.
- Os primeiros 417 são o levantamento de 03/12/2026 (Geo360 da Prefeitura e imprensa). Os outros 45 são novos: áreas públicas onde a conferência de imagem deste pacote viu campo ou quadra, sem nome e sem endereço na fonte.
- **Incompleto**: 45 sem nome e 98 sem endereço (em branco). A maioria está como "Cadastro (a vistoriar)": o cadastro diz a destinação, não garante que o equipamento esteja construído.
- "Instalação esportiva de grande equipamento" pode incluir estádio ou clube que não é público; o Geo360 não diz o dono.
- O campo `grupo` permite filtrar só o que é esporte (deixar de fora parques e áreas de lazer).

## Mudanças de código sugeridas (não aplicadas)

Trechos atuais copiados do commit `fe129cd`. São sugestões; nenhum arquivo do sistema foi alterado.

### 1. Áreas verdes e imóveis públicos pela classificação nova

Arquivo: `docs/js/mapavetorial.js`.

Trecho atual (linha 63):

```js
export const ehAreaVerde = (a = {}) => /AREAS VERDES|PARQUES|RESERVAS ECOL/i.test(a.nm_grupo_d || '') || /PRA[CÇ]A|AREA VERDE|PARQUE|BOSQUE/i.test(a.nm_destin || '');
```

Trecho atual (linha 399):

```js
      ver.areas ? consultar(4, { ...comum, outFields: 'nm_destin,nm_grupo_d', where: '1=1' }, cancelada).catch(() => []) : [],
```

Trecho atual (linhas 446 e 447):

```js
      const servico = (a) => /EDUCAC|SAUDE|SA[UÚ]DE|SEGURAN|ADMINISTR|COMUNIT|ASSISTENC|ABASTEC|CULTUR/i.test(String(a.nm_grupo_d || ''));
      const lista = areas.filter((f) => f.geometry?.rings && (verde ? ehAreaVerde(f.attributes) : !ehAreaVerde(f.attributes) && servico(f.attributes)));
```

Proposta: carregar `areas_publicas_classificacao.json` uma vez, montar um mapa `objectid -> classe`, pedir também o `objectid` na consulta da linha 399 (`outFields: 'objectid,nm_destin,nm_grupo_d'`) e decidir por ele:

```js
const classeDaArea = (a = {}) => CLASSES.get(a.objectid) || (ehAreaVerde(a) ? 'verde' : 'outro');   // CLASSES: Map do arquivo novo
// linha 447:
const lista = areas.filter((f) => f.geometry?.rings && classeDaArea(f.attributes) === (verde ? 'verde' : 'equipamento'));
```

A regra atual fica como reserva para área que não esteja no arquivo. Efeito medido nos dados: das 1.576 áreas que a regra atual pinta como imóvel público, 1.023 são lote vazio, mata ou área ocupada, e 79 são campo ou quadra; 278 áreas que hoje ficam de fora passam a verde e 178 passam a equipamento; 272 áreas hoje verdes têm uso atual de invasão, templo ou uso particular no cadastro (o Parque Vaca Brava entre elas).

### 2. Parques que faltam

Desenhar `parques_faltantes.geojson` junto das áreas verdes (mesma cor). Usar o campo `situacao` para decidir se entram só os "ausente" ou também os "parcial" (nos parciais, parte do contorno já está na camada Área Pública e ficaria desenhada duas vezes).

### 3. Vazios Urbanos

Na camada 16 de `Mapa_UsoDoSoloNew`, não desenhar os registros cujo `ESRI_OID` (ou `id`) esteja em `vazios_urbanos_excluir.json`. Sugestão: filtrar por `classe_da_area_publica` "verde" e "equipamento" sempre; "outro" a critério.

### 4. Unidades Territoriais

O arquivo já vem em GeoJSON WGS84. Cor de preenchimento e contorno estão em `unidades_territoriais_camada.json` (`drawingInfo`). O rótulo natural é o campo de sigla.

## Regras cumpridas

- Nenhuma senha, token ou chave em nenhum arquivo.
- Por decisão do titular (05/12/2026), nenhuma informação pública foi suprimida: a regra anterior de nomes de pessoas só no QSA deixou de valer.
- Nada foi estimado: o que a fonte não traz está em branco e listado acima.
