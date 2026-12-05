# Conferência em tela (Parte B)

Data: 05/12/2026. Navegador: Chrome do titular, logado como "Visitante". Tela de 1400 × 846 pontos. Os prints estão na pasta `prints/` do pacote. Nada foi alterado no sistema.

**Atenção:** o site publicado está na versão **1.69.0**, não na 1.67.0 pedida como base. A conferência abaixo é da 1.69.0.

| # | Item | Esperado | Câmera (rodapé) | O que apareceu | Resultado | Print |
|---|---|---|---|---|---|---|
| 1 | "Sobre" | versão 1.67.0 | 11,80 km | "Versão 1.69.0", dados extraídos em 23/11/2026, 216 camadas, 1.209 bairros | diferente do esperado (versão mais nova) | 02 |
| 2 | Ao abrir | nada marcado | 11,80 km | Nenhuma camada ligada. Depois de recarregar a página, as camadas também voltaram desligadas | conforme | 01 |
| 3 | Base Cadastral ligada, sem item | não desenha nada | 11,80 km | Chave do grupo ligada ("8" itens, nenhum marcado) e nada desenhado | conforme | 03 |
| 4 | Nomes de ruas entre 10 e 5 km | só avenidas | 6,86 km | Só "Av. Goiás" | conforme | 04 |
| 5 | Nomes de ruas abaixo de 5 km | todas as ruas | 4,16 km | "R. 28 de Setembro", "R. Tropical", "Av. do Povo", "Av. Goiás" | conforme | 06 |
| 6 | Perto de 5 km | sem sobreposição; ruas só abaixo de 5 km | 5,13 km | Sem sobreposição de nomes. Mas **"R. 28 de Setembro" (rua, não avenida) já aparece a 5,13 km**, acima do limite de 5 km | pequena diferença no limite | 05 |
| 7 | Lotes | limites aparecem até 5 km | 4,16 km e 5,14 km | Limites visíveis a 4,16 km; somem a 5,14 km | conforme | 07, 08 |
| 8 | Número do lote | preto com contorno branco, só abaixo de 2 km | 1,77 km e 2,17 km | Número preto com contorno branco a 1,77 km; nenhum número a 2,17 km | conforme | 09, 10 |
| 9 | Número Predial Oficial | branco com contorno preto, sem ultrapassar o lote | 1,25 km | Branco com contorno preto (ex.: "1845", "1559"). Na maioria fica dentro do lote. Os números duplos ("1407 / 1413", "1540 / 1544", "1498 / 1807") ocupam toda a largura do lote estreito e encostam ou passam um pouco do limite | quase conforme; ver números duplos | 11 |
| 10 | Segmentos de Logradouro a 5 km | aparecem todos | 4,80 km | Malha de segmentos em toda a tela, sem falhas visíveis | conforme | 12 |
| 11 | Clique em segmento | abre segmento ou cruzamento, sem abrir bairro | 4,80 km | Abriu só a ficha "R C 25 · Segmento de logradouro" (extensão do logradouro 422 m, 3 segmentos, este segmento 153 m, asfalto, campos de sentido e larguras "a informar"). A ficha do bairro não abriu | conforme | 13 |
| 12 | Planta de Valores | visível de longe | 8,06 km | Planta de Valores desenhada na cidade inteira (verde a vermelho) | conforme | 16 |
| 13 | Proprietário | some acima de 5 km | 8,06 km e 4,77 km | Nada a 8,06 km; lotes coloridos a 4,77 km. A 4,77 km o desenho cobre um retângulo em volta do centro da tela, não a tela toda (a faixa do alto, mais distante, fica sem desenho) | conforme; observação sobre a área desenhada | 17, 18 |
| 14 | Subtítulo de Áreas Particulares | liga e desliga os itens | 4,80 km | Ligar a chave marcou os seis itens (Prédios, Condomínios, Planta de Valores, Particular, Glebas, Vazios Urbanos) e desenhou tudo. Desligar desmarcou os seis e apagou o desenho. Ao desligar, a chave do grupo "Cadastro Imobiliário" também desligou | conforme; ver observação | 14, 15 |

## Observações fora da lista

- **Busca**: "Rua C-255" não encontra nada ("Nada encontrado"). "Jardim América" encontra o bairro (41.012 habitantes) e lugares (EM Jardim América, CMEI Jardim América, CIAMS Jardim America). Print 19.
- **Busca com Enter**: digitar "EM Jardim América" e apertar Enter não levou a câmera ao lugar; foi preciso clicar no resultado.
- **Endereço com posição** (`#v=...` na barra de endereço): mudar só o trecho depois de `#` não move a câmera; só funciona recarregando a página.
- A rolagem do mouse às vezes dá saltos grandes (de 1,25 km para 70 km com 6 toques).

## Resumo

Conforme: 11 itens. Com diferença: versão (1.69.0 em vez de 1.67.0) e nome de rua aparecendo a 5,13 km. Quase conforme: números prediais duplos no limite do lote. Nenhum item quebrado.
