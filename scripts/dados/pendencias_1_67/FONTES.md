# Fontes

Todas consultadas em **05/12/2026**, salvo indicação. Endereço base do servidor municipal (Mapa Fácil, Prefeitura de Goiânia): `https://portalmapa.goiania.go.gov.br/servicogyn/rest/services/MapaServer/`.

## Servidor municipal (Mapa Fácil)

| Dado | Endereço | Total conferido | Usado em |
|---|---|---|---|
| Unidades Territoriais | `Mapa_Simplifica_Goiania_UsoDoSolo/FeatureServer/3/query` (o `MapServer/3/query` recusa consulta) e `Mapa_Simplifica_Goiania_UsoDoSolo/MapServer/3?f=json` | 2.988 | unidades_territoriais.geojson, unidades_territoriais_camada.json |
| Área Pública | `Feature_Base/MapServer/4` | 8.436 | areas_publicas_classificacao.json, vazios_urbanos_excluir.json, esporte.json |
| Parque | `Mapa_MeioAmbiente/MapServer/11` | 53 | parques_faltantes.geojson, vazios_urbanos_excluir.json |
| Unidade de Conservação | `Mapa_MeioAmbiente/MapServer/12` | 224 | parques_faltantes.geojson, vazios_urbanos_excluir.json |
| Vazios Urbanos | `Mapa_UsoDoSoloNew/MapServer/16` | 104.715 no portal em 05/12/2026; 104.762 na cópia do banco do sistema (commit fe129cd), que foi a usada | vazios_urbanos_excluir.json |
| Estabelecimentos de educação e de saúde | `Mapa_Acessibilidade/MapServer/1, 2, 3, 5, 6, 7, 8, 9` e `Mapa_PontosNotaveis/MapServer/1` (cópia do banco do sistema no commit fe129cd; o portal não devolve a geometria dessas camadas) | — | nomes dos equipamentos na classificação das áreas; coordenadas de escolas particulares |
| Terminais de Ônibus | `Mapa_Acessibilidade/MapServer/40` (cópia do banco do sistema no commit fe129cd) | 21 | corredores_trechos.json |

## Outras fontes públicas

| Dado | Fonte e endereço | Data do dado | Usado em |
|---|---|---|---|
| Imagem de satélite | Esri World Imagery, `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer` | data da imagem não informada por ponto; consulta em 05/12/2026 | conferência por imagem em areas_publicas_classificacao.json e esporte.json |
| Catálogo de Escolas (coordenadas) | INEP, painel Catálogo de Escolas, `https://anonymousdata.inep.gov.br/analytics/saw.dll?Portal&PortalPath=%2Fshared%2FCenso%20da%20Educa%C3%A7%C3%A3o%20B%C3%A1sica%2F_portal%2FCat%C3%A1logo%20de%20Escolas` (página de entrada: `https://www.gov.br/inep/pt-br/acesso-a-informacao/dados-abertos/inep-data/catalogo-de-escolas`), exportação CSV de Goiás | exportado em 05/12/2026 | escolas_particulares.json |
| Escolas | INEP, Microdados do Censo Escolar da Educação Básica 2024, `https://download.inep.gov.br/dados_abertos/microdados_censo_escolar_2024.zip` | Censo 2024; arquivo modificado em 08/07/2026 | escolas_particulares.json; escolas públicas usadas para dar nome às áreas |
| Saúde | Ministério da Saúde, CNES, arquivo aberto `cnes_estabelecimentos.csv` (dados abertos do Ministério da Saúde, hospedagem S3) | arquivo de 11/06/2025 | saude_particular.json; unidades públicas usadas para dar nome às áreas |
| CNPJ e sócios | Receita Federal do Brasil, Dados Abertos do CNPJ, `https://arquivos.receitafederal.gov.br/index.php/s/YggdBLfdninEJX9`, pasta `2026-11` (arquivos Estabelecimentos0 a 9, Empresas0 a 9, Socios0 a 9, Cnaes, Qualificacoes, Naturezas) | competência novembro de 2026 | empresas_cnpj.json, empresas_qsa.json |
| Equipamentos, áreas e parques do Geo360 | Prefeitura de Goiânia, Geo360 (`https://portal-goiania.geo360.com.br`), levantamento já incorporado ao sistema em `docs/data/geo360/` | consulta em 03/12/2026 | nomes dos equipamentos na classificação das áreas; esporte.json |
| Quadros de frequência das linhas | RMTC Goiânia, `https://www.rmtcgoiania.com.br/components/com_rmtclinhas/frequencia/{número da linha}.html` (página "Linhas e Trajetos", `https://www.rmtcgoiania.com.br/linhas-e-trajetos/toda-a-rede`) | cada quadro tem a sua data, gravada no campo `quadro_modificado_no_site_em` | linhas_horarios.json |
| Lista das 275 linhas | `docs/data/transporte/linhas_onibus.json` do commit fe129cd (origem: RMTC) | 03/12/2026 | linhas_horarios.json |

## Corredores de ônibus (item 7)

Coordenadas de praças e cruzamento: busca de lugares do Google (Google Places), consulta em 05/12/2026.

Não foi encontrado cadastro oficial com o traçado. As informações vêm de:

- Doutor Multas, "Faixa de Ônibus em Goiânia", `https://doutormultas.com.br/faixa-onibus-goiania/` (publicado em 12/04/2023, atualizado em 04/09/2026).
- Rodrigues, Souza Filho e Gomes, "Corredores Preferenciais - BRS como mecanismo de ganho de velocidade operacional no transporte coletivo: um estudo de caso para Goiânia", trabalho de conclusão de curso, Engenharia Civil da UFG, 2014, `https://files.cercomp.ufg.br/weby/up/140/o/CORREDORES_PREFERENCIAIS_-_BRS_COMO_MECANISMO_DE_GANHO_DE_VELOCIDADE_OPERACIONAL_NO_TRANSPORTE_COLETIVO_UM_ESTUDO_DE_CASO_PARA_GOI%C3%82NIA.pdf` (traz tabela da Prefeitura de Goiânia de 2014).
- Blog da RMTC, "RMTC vive a expectativa da implantação de novos corredores preferenciais", 29/10/2012, `https://noticiasdarede.rmtcgoiania.com.br/2012/10/29/rmtc-vive-a-expectativa-da-implantacao-de-novos-corredores-preferenciais/`.
- A Redação, "Corredores de ônibus são liberados para motociclistas em Goiânia", janeiro de 2025, `https://www.aredacao.com.br/noticias/224174/corredores-de-onibus-sao-liberados-para-motociclistas-em-goiania`.
- Expresso 360, "Novo trecho do BRT integra série de iniciativas para otimizar mobilidade em Goiânia", `https://expresso360.com.br/novo-trecho-do-brt-integra-serie-de-iniciativas-para-otimizar-mobilidade-em-goiania/`.

## Fontes que não responderam

- API de dados abertos do CNES (`apidadosabertos.saude.gov.br`): sem resposta. Base mensal do CNES (`https://cnes.datasus.gov.br/EstatisticasServlet?path=BASE_DE_DADOS_CNES_202610.ZIP` e `_202609.ZIP`): transferência interrompida ou erro 500 em todas as tentativas de 05/12/2026. Por isso a saúde ficou com o arquivo de 11/06/2025.
- Censo Escolar 2025: ainda não publicado no endereço de dados abertos (erro 404).
- Quadros de frequência de 10 linhas da RMTC: erro 404 (lista no arquivo de orientações).
- Academias ao ar livre (4 registros de esporte.json): o endereço eletrônico das notícias de 2026 não foi guardado no levantamento de 03/12/2026.
- O servidor do INEP entrega o certificado sem a cadeia intermediária. A conexão foi feita com verificação completa, acrescentando o certificado intermediário publicado pela própria autoridade certificadora (GlobalSign/RNP).
