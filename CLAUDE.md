# MVMF · mapa do repositório

App do time de futebol de sábado (Azul x Verde). Cloudflare Worker + D1 `mvmf`, plano gratuito.
Endereço: https://mvmf-app.rafawendling.workers.dev. Repositório **público**: nada de segredo ou celular aqui.

## Antes de abrir código
- Regras de negócio e detalhes de cada módulo: `docs/regras-e-modulos.md`. Leia **só a seção** do módulo
  (`grep -n "^## " docs/regras-e-modulos.md` e depois `sed -n 'início,fimp'`).
- Arquivos grandes não se leem inteiros: `src/index.js` (~1.950 linhas) e `public/js/app.js` (~720).
  Ache a função com `grep -n "function nome\|nome(" arquivo` e leia só o trecho com `sed -n`.

## Mapa dos arquivos
| Arquivo | O que faz |
|---|---|
| `src/index.js` | API inteira (Worker): rotas em `rotear()`, login/sessão, permissões (`PERMISSOES`, `PERM_ADMIN`), presença, notificações, placar, previsão, financeiro (rotas), jogadores, jogos, sorteio, cards, votação, churrasco, cron (`tarefasAgendadas`) |
| `src/nota.js` | Nota geral 0–99, craque da rodada, paredão |
| `src/financeiro.js` | Cálculos do financeiro (situação, mensalidades, caixa) |
| `src/push.js` | Web Push sem dependências (VAPID, criptografia) |
| `public/index.html` | Página única; carrega os scripts de `public/js` na ordem |
| `public/js/app.js` | Estrutura geral: tela inicial, menus, perfis no front (`temPerm`), administração, Minha conta |
| `public/js/estatisticas.js` | Rankings, Jogos, ficha, recordes, conquistas, foto do jogo |
| `public/js/lancar.js` | Lançar jogo |
| `public/js/motor-sorteio.js` / `sorteio.js` | Algoritmo do sorteio / tela do sorteio, capitão, WhatsApp |
| `public/js/cards.js` | Cards estilo FIFA, verso, parcerias, card do craque |
| `public/js/votar.js` | Votação pós-jogo e de atributos |
| `public/js/presenca.js` | Presença e lista do próximo jogo |
| `public/js/placar.js` | Placar ao vivo |
| `public/js/campo.js` | Times do dia em campo (formações, PNG) |
| `public/js/resumo.js` | Resumo da rodada em PNG |
| `public/js/financeiro.js` | Tela do financeiro |
| `public/js/churrasco.js` | Churrasco pós-jogo |
| `public/js/config.js` | Tela de Configurações (`CFG_GRUPOS`) |
| `public/js/notificacoes.js`, `public/sw.js` | Inscrição nas notificações e service worker |
| `public/app.css` | Estilos |
| `migrations/` | Esquema do D1, numerado (última: 0029) |
| `test/` | Testes (`*.test.mjs`), banco simulado (`d1-local.mjs`), servidor local (`servidor-local.mjs`) |
| `scripts/gerar_seed.py`, `dados/` | Importação dos jogos de 2026 (não mexer sem pedido) |

## Convenções
- Português em tudo: textos, variáveis, rotas, tabelas.
- Sem dependências npm: Worker em JS puro; front em JS clássico, sem build. Os scripts do front dividem o escopo
  global (`$`, `esc`, `S`, `LC`, `API`): nome novo global não pode repetir um existente.
- D1 gratuito: até 50 consultas por requisição e 100 parâmetros por consulta. Para gravar listas, use `json_each(?)`
  com um JSON (exemplo: `adminSalvarJogo`).
- Limite de 50 consultas: nada de consulta dentro de laço por pessoa; avisos diferentes por pessoa saem por `notificarCada`.
- Atributo `hidden` sempre esconde (regra global no fim do `app.css`).
- Banco: mudança = arquivo novo `migrations/000N_descricao.sql` (nunca editar migração antiga).
- Configuração nova: chave na tabela `config` + item em `CFG_GRUPOS` (`public/js/config.js`) com texto explicativo.
- Segredos (`ADMIN_CELULARES`, `SEGREDO`) ficam em Settings > Variables and Secrets da Cloudflare; chaves VAPID na tabela `chaves`.

## Testar
- `npm test` (Node 22+): 66 testes da API com banco simulado. Teste novo para cada regra nova.
- `npm run local`: app em http://localhost:8787 com os dados de 2026 (admin: celular 51 99999-0000).

## Publicar e conferir
1. Migração nova: `npx wrangler d1 migrations apply mvmf --remote` (ou pelo conector Cloudflare) **antes** do push
   do código que depende dela.
2. `git push` no `main`: a Cloudflare publica sozinha.
3. Conferir no endereço do app (recarregar; o service worker pode segurar a versão antiga por um instante).
