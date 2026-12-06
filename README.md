# MVMF — Menos Velozes Mais Furiosos

App do grupo de futebol de sábado (Azul x Verde): estatísticas, lançamento de jogos, acesso individual dos jogadores
e, nas próximas fases, sorteio dos times, votação pós-jogo e cards no estilo FIFA.

Roda de graça na Cloudflare: **Workers** (site + API) e **D1** (banco de dados).

## Fases

| Fase | O que entra | Situação |
|---|---|---|
| 1 | Base, importação de 2026, login (celular + PIN + aprovação), administração, estatísticas, lançamento de jogos | ✅ pronta |
| 2 | Sorteio dos times (potes, posições, regras especiais, atrasados, WhatsApp) | a fazer |
| 3 | Votação pós-jogo (notas de 1 a 5) e nota geral | a fazer |
| 4 | Cards no estilo FIFA, fotos, atributos e revisão periódica | a fazer |

## Publicar (uma vez só)

1. Cloudflare → **Workers & Pages → Create → Import a repository** → escolha `rafawendling/mvmf-app`.
   - Project name: `mvmf-app` · Build command: *(vazio)* · Deploy command: `npx wrangler deploy`
2. Depois do primeiro deploy, em **mvmf-app → Settings → Variables and Secrets**:
   - `ADMIN_CELULARES` (Secret): o seu celular com DDD, só números. Ex.: `51999998888`
   - `SEGREDO` (Secret): uma frase qualquer, longa, que ninguém saiba
3. Abra o endereço `https://mvmf-app.rafawendling.workers.dev`, toque em **Entrar**, digite o seu celular,
   escolha o seu nome na lista e crie o seu PIN. Você entra como administrador.

O banco `mvmf` já foi criado e preenchido com os 28 jogos de 2026 (pasta `migrations/`).

## Como funciona o acesso

- O administrador cadastra o celular de cada jogador (Administração → Jogadores).
- No primeiro acesso o jogador digita o celular e cria um PIN de 4 números; o acesso fica **pendente**.
- O administrador aprova em Administração → Acessos. Depois disso o celular fica conectado por 180 dias.
- Esqueceu o PIN ou trocou de celular: **Resetar PIN**. 5 PINs errados travam o acesso por 15 minutos.
- Tudo fica registrado em Administração → Registro.

## Desenvolvimento

```bash
npm test          # testes da API com banco simulado (Node 22+)
npm run local     # app em http://localhost:8787 com os dados de 2026 (admin: 51 99999-0000)
npm run seed      # regenera migrations/0002 a partir de dados/importacao_2026.json
```

Estrutura:

```
src/index.js            API (Worker)
public/                 app (HTML, CSS, JS) — estatisticas.js, lancar.js, app.js
migrations/             esquema e dados do banco D1
dados/                  dados de importação de 2026
test/                   testes e servidor local
```

Novas tabelas ou colunas: crie `migrations/000N_descricao.sql` e aplique com
`npx wrangler d1 migrations apply mvmf --remote`.
