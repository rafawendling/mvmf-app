# Regras de negócio e notas por módulo (MVMF)

Leia só a seção do módulo que vai mexer (ache com `grep -n "^## " docs/regras-e-modulos.md`).
Quando uma regra mudar, corrija aqui na mesma alteração do código.

## Regras de negócio do grupo

- Jogos de linha e jogos no gol são contados separadamente; rankings de jogadores usam só jogos na linha.
- Mínimo de presença (config `min_presenca`, padrão 30%) vale para todos os rankings; quem não atinge vai para o fim em cinza.
- Gol contra sempre tem autor (linha do jogador que fez). Placar = gols do time + gols contra do adversário.
- Votação: notas de 1 a 5, só fixos que jogaram votam, ninguém vota em si, voto anônimo, descarte de extremos configurável.
  O envio das notas da rodada é definitivo (confirmação no app; o servidor recusa segundo envio).
- Convidados recebem votos e acumulam histórico, mas não votam.
- Posições: Goleiro, Defesa, Ala, Meio defensivo, Meio ofensivo, Atacante (principal e secundária), podem mudar.
- `joga_no_gol`: jogador de linha que às vezes vai para o gol (ex.: Gabriel). O goleiro de cada jogo é definido no dia.
- Sorteio: potes por nota geral, goleiros entram no sorteio, regras "nunca juntos"/"sempre juntos" (obrigatórias),
  "sempre que possível separados" (`sp_separados`, custo 30: o equilíbrio nunca a quebra, só outras regras)
  e "preferencialmente separados/juntos" (custo `peso_regra_preferencial`, quebradas se desequilibrarem os times);
  também time fixo (sempre/preferencialmente no Azul ou Verde), grupo "nunca todos no mesmo time" e as opções
  `rodizio_banco`, `dividir_convidados`, `equilibrar_atributos` (desligadas por padrão).
- Goleiros no sorteio: só 2 entram como goleiros titulares (os de maior nota). Com 3 ou mais marcados, o(s) de menor nota ficam de
  **reserva de gol**: nunca entram na linha, nos potes, na força nem nas posições. O lado alterna a cada jogo (vai para o oposto ao
  do último jogo que teve reserva de gol; sem histórico, sorteia). Com linha ímpar e 1 goleiro extra, o time com o extra fica com a
  linha menor (9 x 8 na linha, 9 jogadores de cada lado). Publicado como `goleiro = 1`, `titular = 0` (banco em "Times do dia").
- Potes (`qtd_potes`): a linha é ordenada pela nota geral e dividida em potes de tamanhos parecidos (os primeiros ficam com a sobra).
  Cada pote é dividido meio a meio entre os times (sobra de 1 só em pote ímpar); o sorteio nunca quebra isso. Dentro dos potes,
  escolhe-se uma das divisões de menor custo (força, posições, regras, atributos, convidados, pé, repetição do último jogo).
  O resultado mostra o quadro de potes; trocas manuais (toque) continuam livres e o quadro avisa em vermelho quando desequilibram.
- Posições equilibradas no sorteio (`peso_posicao`): cada posição principal dividida entre os times; meio defensivo e
  meio ofensivo contam separados e só se misturam quando não há par.
- Titulares/banco: primeiro quem jogou o jogo anterior (convidados por último); no empate, quem cobre uma posição que
  nenhum titular cobre — nem como posição secundária — começa jogando (`definirTitulares`).
- Pé preferencial (`jogadores.pe`: Destro, Canhoto, Ambidestro): aparece no card e desempata o sorteio dividindo os canhotos (`peso_pe`).
- Regras do sorteio (juntos/separados, time fixo, grupo) valem também para goleiros: `custoRegras` conta a melhor forma de colocar os dois
  no gol (`opcoesGol`) e o aviso aparece se não der para cumprir.
- Opções "Espalhar convidados" e "Equilibrar atributos" em Regras do sorteio usam a mesma importância (0 a 2,5) de Configurações.

## Nota geral

Nota geral (0–99) calculada em `src/nota.js`: votação (atributos + notas das rodadas encerradas) e números dos jogos;
atributos pesam conforme a posição principal (padrão em `PESOS_POSICAO`, ajustável nas chaves `pp_<posição>_<atributo>`,
liga/desliga em `atributos_por_posicao`); números dos jogos dos últimos 12 meses antes de cada jogo (janela móvel em
`numerosAte`, não zera na virada do ano): `num_peso_aproveitamento`/`num_peso_gols` (goleiro: `num_gol_*`);
a tela de Configurações fica em `public/js/config.js` (`CFG_GRUPOS`): cada item tem tipo de controle (liga/desliga, hora,
+ e −, %, prazo = dia antes + hora, par = divisão entre duas chaves, imp = importância 0–3), texto explicativo e `se`
(só aparece com outra chave ligada); chave nova sem grupo cai em "Outras". Horas são salvas como HH:MM ("16" → "16:00");
votos de 1 a 5 viram 40 a 99; nota só conta com `votos_min` votos; nota inicial do admin (`nota_ajuste`) é só o ponto de partida.
O sorteio usa a nota geral convertida para 1–5. Cards só para fixos e convidados marcados (`card_convidado`). Quem vê (`cards_publicos`): 0 só o admin, 1 todos veem todos,
2 cada um vê só o seu (logado; `renderMeuCard`). No modo 2 o servidor manda só o próprio card completo e, dos craques, só os dados
do card de craque (`soCraque`, sem nota, faixa, atributos ou rodadas): o craque da rodada aparece para todos em 1 e 2.
Visual: `cards_faixas = 0` → card padrão azul/verde e destaque preto/dourado (nota ≥ `faixa_destaque`); 1 → bronze/prata/ouro/destaque.

## Craque da rodada

Craque da rodada: maior média do grupo após a votação encerrar (empate: todos; mínimo de max(3, `votos_min`) votos), calculado em `craquesDasRodadas`;
conta como estatística (Destaques, ficha), aparece em Jogos e no topo de Cards e gera PNG (canvas) para o WhatsApp.
Aviso do craque: `notif_craque_automatico` (padrão desligado). Ligado, o cron envia quando a votação encerra; desligado, só pelo botão
em Administração › Votações (`/api/admin/votacoes/:id/avisar-craque`, permissão `craque_aviso`, que nenhum perfil tem além do admin até ser marcada).
Só sai se houver craque, uma vez por jogo (`notif_enviadas`).
O card do craque não mostra nota geral nem atributos (e não vira): nota da rodada no canto e quadros do jogo (gols ou sofridos, placar, votos).

## Avaliação de atributos

Avaliação de atributos pode ser reaberta (mantém as notas). Ao encerrar, as notas são copiadas para `atributos_encerrados`;
enquanto reaberta, os cards usam essa cópia.

## Perfis de acesso

Perfis de acesso (tabela `perfis`, `acessos.perfil_id`): permissões em `PERMISSOES` (index.js); perfil `admin` pode tudo,
`visitante` vale sem login (só `estatisticas`/`cards`). Rotas /api/admin checam a permissão em `PERM_ADMIN`/`PERM_ADMIN_LEITURA`.
No front, `temPerm()` decide os botões da tela inicial (`renderInicio`) e as abas da administração (`ABAS_ADMIN`):
botão sem permissão ou de recurso desligado não aparece. Cada um envia a própria foto em Minha conta (`/api/minha/foto`).
Quem não é administrador não mexe no acesso nem no cadastro de um administrador, não muda o próprio perfil e só dá permissões que tem.
Inativar um jogador apaga as sessões e os aparelhos dele e barra a entrada. Resetar o PIN volta o acesso para `pendente` (aprovar só depois
de criar o novo PIN); a exceção é o celular em `ADMIN_CELULARES`, que entra direto.

## Presença pelo app

Presença pelo app (`modulo_presenca`): tabelas `presencas` e `listas_presenca` (ajustes de um jogo só); próximo jogo por
`jogo_dia`/`jogo_hora`/`jogo_duracao` no fuso `fuso_horas`; prazos em dias antes do jogo (`presenca_*`); ordem: fixos que
confirmaram dentro da prioridade, depois por hora; o que passa das vagas vai para a fila (`montarLista`). O sorteio recebe a lista em `B.lista`.
Próximo jogo = `dataDoProximoJogo` (index.js): o sábado cujo jogo ainda não terminou (`proximaDataJogo`), mas se o jogo desse dia já foi lançado como `finalizado` vale o sábado seguinte (some a faixa de confirmação da tela inicial assim que o jogo é publicado; com a lista ainda não aberta, o topo da tela inicial fica sem faixa até ela abrir). Vale também para previsão e agenda.
Dias sem jogo (`dias_sem_jogo`, rotas `/api/admin/sem-jogo/:data`, permissão `presenca_gerenciar`): `dataDoProximoJogo` pula essas datas (lista,
lembretes, previsão, agenda com EXDATE e sorteio vão para o jogo seguinte). Só no dia da semana do jogo, de hoje em diante; não vale para jogo
finalizado ou com placar iniciado; times já publicados pedem confirmação e somem dos dados públicos. Aviso a todos é opcional e vem desligado.
O botão "Lista do próximo jogo" da tela inicial sempre abre a tela da lista (abrir a lista é lá dentro).
As confirmações ficam guardadas para o "Desfazer"; publicar times ou lançar resultado no dia tira a marca. Os jogadores veem `faixaSemJogo`.
Tela inicial: bloco "Você vai?" acima de tudo (`#topo-pres`, `topoPresenca`, só na tela inicial) vira faixa depois de responder.
A tela do jogador é simples (sem horários, "não vão" e "faltam responder" — o servidor só manda isso para `presenca_gerenciar`).
Quem organiza usa a aba `lista` (`renderListaOrg`): abrir/fechar agora (`abrirAgora`/`fecharAgora`), faltam responder
com um toque, lembrete manual (`/api/admin/listas/:data/lembrar`, notifica quem não respondeu e lista quem está sem
notificação para mandar no WhatsApp), vagas e prazos, WhatsApp e Sortear. Tela inicial em seções (Organização, Agora, Estatísticas, Meu,
Administração); as 5 estatísticas viram um botão só com abas (`ABAS_STATS`, `#abas-stats`). Cada botão de
administração abre só as abas do seu assunto (`GRUPOS_ADMIN` em app.js), com o nome dele no título.
`abrirAgora` também reabre a lista fechada: volta ao prazo padrão ou, se ele já passou, fica aberta até o jogo.

## Notificações

Notificações (`modulo_notificacoes`, `src/push.js`): Web Push sem dependências (RFC 8291 + VAPID); chaves VAPID geradas
pelo próprio Worker na tabela `chaves` (nunca no repositório). `notificar()` põe na `notif_fila` só os aparelhos de quem quer o
tipo (`TIPOS_NOTIF`, preferências em `notif_prefs`); `notif_enviadas` evita aviso repetido. Envio em poucos por vez
(`processarFila`) via `ctx.waitUntil` e pelo cron de 1 minuto (`scheduled` → `tarefasAgendadas`: lista aberta, lembretes, craque).
Aparelho que responde 404/410 é apagado. No iPhone só funciona com o app instalado na tela de início. Service worker: `public/sw.js`.
`notificarCada` manda uma mensagem diferente por pessoa com número fixo de consultas. Convite para ativar na tela inicial: `faixaNotificacoes`
("Agora não" esconde por 15 dias). Toque na notificação com o app aberto: `popstate` → `abrirDeFora` (busca os dados e abre a tela).

## Financeiro

Financeiro (`modulo_financeiro`, cálculos em `src/financeiro.js`, tela em `public/js/financeiro.js`): situação inicial
(`fin_data_corte`, `fin_caixa_inicial`, `fin_saldos_iniciais`: − atraso / + crédito até o corte); o app cobra a partir do mês
seguinte ao corte. Mensalidade por pessoa em `fin_mensalidades` (valor/situação ativa, suspensa, encerrada a partir de um mês).
O total pago quita primeiro a dívida mais antiga; sobra vira crédito; mês só atrasa depois do último dia. Lançamentos em
`fin_lancamentos` (mensalidade, convidado com valor livre, receita, despesa paga ou em aberto; cancelar = `cancelado_em`).
Categorias abertas em `fin_categorias`. Chaves `fin_*` ficam fora da tela de Configurações (Pix e início têm tela própria).
Permissões: `fin_propria` (própria situação + Pix), `fin_caixa` (caixa), `fin_todos` (mensalistas/atrasados), `fin_lancar`.
Valores digitados: `valorDigitado` (app) e `valorOk` (servidor) aceitam "70,50", "70.50", "1.200" e "1.200,00". Situação inicial: Em dia / Deve /
Tem crédito + valor (o teclado do iPhone não tem o sinal de menos). Lançamento com data até o corte é recusado (já está no saldo inicial);
mudar o corte leva junto as mensalidades do primeiro mês. Compra do churrasco não aparece em "Meus pagamentos".

## Destaques da rodada

Destaques da rodada (`modulo_destaques`): artilheiro = mais gols no jogo (empate: todos); paredão = goleiro com a maior
nota da rodada (`paredoesDasRodadas` em nota.js). Recordes e conquistas (`modulo_recordes`) calculados no front (`recordes`,
`conquistas` em estatisticas.js). Período (mês/semestre/ano/tudo, `PER`): base = ano vigente (aparece mesmo sem jogos;
anteriores no seletor); `S` = período escolhido, `SA` = todos os jogos (Jogos e conquistas), `S12` = últimos 12 meses
(verso dos cards, `statsDoSite`); o mínimo de presença vale sobre os jogos do período.

## Previsão e agenda

Previsão e agenda (`modulo_previsao`, `modulo_agenda`): local em `jogo_local`/`jogo_lat`/`jogo_lon` (busca pelo nome ou endereço
no OpenStreetMap, com o geocoding do Open-Meteo como reserva); previsão do Open-Meteo para as horas do jogo, guardada no cache
por 30 min; aparece a partir de `previsao_dias` antes do jogo; o cron avisa quem organiza se a chuva passar de
`previsao_alerta_chuva`% (uma vez por jogo). `/api/agenda.ics` = evento semanal com lembrete. Resumo da rodada: PNG no
canvas (`public/js/resumo.js`), botão no detalhe de cada jogo em Jogos.

## Placar ao vivo

Placar ao vivo (`modulo_placar`, `public/js/placar.js`, rotas `/api/admin/placar/:data/...` e `/api/placar` para acompanhar):
só em jogo com times publicados (`escalado`). Cada lance (`lances`: gol, gol_contra, assistencia com `ref_id` do gol, defesa)
soma direto em `participacoes` (gols, gols_contra, assistencias, defesas); desfazer subtrai (e leva a assistência junto).
Cronômetro em `jogos.vivo_inicio`/`vivo_acumulado`; `vivo_ativo` = já começou (aparece "Ao vivo" para todos).
Cronômetro com um botão principal (`plControles`): Iniciar 1º tempo → Pausar/Continuar; pausado aparece "Encerrar 1º tempo"
(no 2º, "Encerrar jogo"); no intervalo, "Iniciar 2º tempo". Menu "⋯": duração do tempo, zerar relógio, voltar ao 1º tempo, desfazer último.
Duração de cada tempo: `config.placar_tempo_min` (padrão 20), trocável no jogo antes de iniciar (`jogos.vivo_tempo_min`, ação `duracao`).
Alarme: `jogos.vivo_aviso` = segundo do tempo em que toca (nulo = duração; -1 = desligado). Ao chegar, toca e pisca em todos com o placar
aberto e o relógio segue. Admin: "Pausar" (pausar depois do fim põe -1) ou "+5 min" (ação `mais_tempo`); quem só acompanha tem "Silenciar"
(só no próprio celular). Iniciar 2º tempo e zerar voltam o alarme para a duração; "voltar" de etapa desliga. Reserva: o cron manda push
`fim_tempo` uma vez por tempo/aviso (`notif_enviadas`); vem ligado para quem marca o placar (`PERM_MARCAR`) e desligado para os outros.
Som via Web Audio: o iPhone só libera em `touchend`/`click` (nunca `pointerdown`) e o interrompe ao bloquear a tela, então todo toque e a
volta ao app religam (`plAudio`). Durante o bip, `navigator.audioSession` = "playback" (toca no silencioso, iOS 17+). Botão "Testar som" antes do 1º tempo.
Nomes dos jogadores na cor do time com letra branca (goleiro em tom mais escuro; banco em branco).
Tela acesa (Wake Lock) em todos com o placar aberto enquanto o jogo está em andamento (até o FIM).
Lances: tocar no jogador sempre abre o painel (Gol / Gol contra / Cancelar, mais assistência e defesa se ligadas). Depois de qualquer
lance ou substituição aparece a barra "Desfazer" por 5 s no topo.
Assistências/defesas ligam em `placar_assistencias`/`placar_defesas`; o toque no jogador sempre abre o painel (sem "segurar").
Tempos (`jogos.vivo_etapa`: 1T → INT → 2T → FIM): "Encerrar 1º tempo" (guarda `vivo_seg1`), "Começar 2º tempo" (relógio zera),
"Encerrar 2º tempo" e só então "Confirmar e lançar o jogo" (finaliza e abre a votação); "Voltar" desfaz a etapa. Lances têm `tempo` (1/2).
Substituição (`placar_substituicao`, desligada por padrão): `participacoes.em_campo` (nulo = titular/goleiro) e tabela
`substituicoes`; só quem está em campo recebe lance; "Desfazer último" desfaz a substituição se ela for a mais recente.
Desligada: todos os relacionados recebem lance. Lançar jogo pela tela antiga preserva assistências, defesas, capitão e em campo.
Lançar jogo: o número da camisa nunca é sugerido (campo opcional, em branco); a escalação em andamento abre com o número em branco. O número não aparece em Times do dia.
Proteção do resultado: `versaoJogo` é a impressão digital do jogo; Lançar jogo manda a versão que abriu e o servidor recusa (409) se mudou.
O rascunho guardado no aparelho é trocado pela versão atual quando ela mudou. Sorteio (`sorteio: true`) não publica sobre jogo finalizado e, com o jogo
em andamento, mantém gols, contras e advertências; quem já tem lance não pode sair dos times. Ao corrigir o jogo, `acertarLances` tira os lances que
sobraram; gol a mais aparece em Jogos como "sem minuto". Registro guarda quem lançou, alterou ou excluiu.

## Capitão

Capitão (`participacoes.capitao`, opcional, um por time): escolhido no resultado do sorteio; selo C. Se a escalação chega sem
o campo `capitao`, o capitão anterior é mantido.

## Times do dia em campo

Times do dia em campo (`public/js/campo.js`): campo inteiro (duas áreas e círculo central), formação padrão 1-3-2-1
(goleiro; defesa + 2 alas; 2 meias; 1 atacante), encaixe pela posição principal (custo 0) ou secundária (1); se alguém ficaria
fora de posição, usa a alternativa de menor custo (`FORMACOES`: 1-2-3-1, 1-3-1-2, 1-2-2-2). Três meias nunca em linha
(`trianguloMeias`): com meia defensivo ele fica atrás; sem, o mais ofensivo fica adiantado. Sempre 7 em campo: sobra vai
para o banco, falta vira vaga vazia. Foto do cadastro ou avatar de silhueta na cor do time (`avatarCampo`). Etiqueta sem número de camisa e sem
formação escrita (nem na tela nem no PNG): quadro vazio na cor do time com borda branca + nome sobre tom claro do time
(`claroDe`); selo C fica na ponta da etiqueta (no PNG é desenhado por último e preso dentro da imagem). Visual sempre no fundo azul-escuro. Abas Azul/Verde na tela; PNG (canvas) com os dois times no
mesmo campo ou de um time (`imagemCampo`).

## Churrasco pós-jogo

Churrasco pós-jogo (`modulo_churrasco`, desligado por padrão; `public/js/churrasco.js`, rotas `/api/churrasco`): só existe quando
alguém com a permissão `churrasco` (Organizador já tem) marca (`churrascos`, um por data). Lista própria em `churrasco_pessoas`
(jogador do time ou nome livre de fora; `trazido_por` = quem leva e paga a parte do convidado; `bebe`; `pago` 0 falta, 1 avisou, 2 confirmado).
Gastos em `churrasco_gastos` (`geral` para todos, `bebida` só para quem bebe; `pago_por`). Divisão em `calcularChurrasco`
(ou valor fixo por pessoa). Fechar a conta: rateio direto (acerto: quem comprou recebe o que pagou menos a própria parte) ou
caixa do time (gastos viram despesas e pagamentos confirmados viram receitas na categoria Churrasco; reabrir cancela).
Faixa "Vai no churrasco?" na tela inicial; sugestão de compra (`churrascometro`) e texto para o WhatsApp.
O rateio fecha em centavos com o total (sobras de 1 centavo vão para as maiores frações). Fechar pelo caixa grava tudo de uma vez
(`lancarChurrascoNoCaixa`), por causa do limite de 50 consultas.

## Fotos dos jogadores

Fotos ficam na tabela `fotos` (base64, reduzidas no celular) e são servidas em `/api/foto/:id`.

## Foto do jogo

Foto do jogo (foto do grupo antes do jogo): tabela `fotos_jogo` (uma por jogo), `/api/foto-jogo/:jogo_id` (GET público;
PUT/DELETE com a permissão `foto_jogo`, que o perfil Organizador já tem). Aparece no detalhe do jogo em Jogos
(`blocoFotoJogo` em estatisticas.js: ver inteira, compartilhar, trocar/remover; input + label por causa do iPhone,
reduzida para 1600 px no celular) e, por opção, no topo do Resumo da rodada (`imagemResumo(R, comFoto)`).

## Atalhos da tela inicial para Jogos
Faixa do cabeçalho é botão: "último jogo" abre Jogos com aquele jogo expandido (`abrirJogo(id)` em estatisticas.js; cada `details.game` tem
`data-jogo`); "próximo jogo · times publicados" abre Times do dia. Botão "Jogos" na seção AGORA (quem tem a permissão `estatisticas`) abre a
lista fechada.
## Navegação e atualização
Histórico com a tela inicial embaixo e uma tela por cima (`registrarAba`): o "voltar" do celular fecha a tela. Ao voltar para o app depois de 30 s,
`atualizarAoVoltar` busca as novidades sem mexer no que está sendo preenchido. Aviso "Conferir nos lançamentos": só para quem lança jogos, nas Estatísticas.

## Verso do card

Verso do card: números, últimas rodadas e Parcerias (`parceriasDoSite` em cards.js, últimos 12 meses): melhor dupla
(mais vitórias jogando junto), mais jogou junto e carrasco (mais derrotas contra); empate: em menos jogos; sem goleiros.
