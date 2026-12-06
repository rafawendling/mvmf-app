-- MVMF — esquema inicial do banco (Cloudflare D1 / SQLite)


-- Jogadores ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS jogadores (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  nome            TEXT NOT NULL UNIQUE COLLATE NOCASE,
  tipo            TEXT NOT NULL DEFAULT 'Fixo' CHECK (tipo IN ('Fixo', 'Convidado')),
  celular         TEXT UNIQUE,                 -- só dígitos: DDD + número (ex.: 51999998888)
  pos_principal   TEXT CHECK (pos_principal  IN ('Goleiro','Defesa','Ala','Meio defensivo','Meio ofensivo','Atacante')),
  pos_secundaria  TEXT CHECK (pos_secundaria IN ('Goleiro','Defesa','Ala','Meio defensivo','Meio ofensivo','Atacante')),
  foto            TEXT,                        -- chave da foto no armazenamento (fase dos cards)
  nota_ajuste     REAL,                        -- ajuste manual do adm (ex.: convidado novo)
  ativo           INTEGER NOT NULL DEFAULT 1,
  criado_em       TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Acesso ao app (celular + PIN + aprovação do administrador) --------------
CREATE TABLE IF NOT EXISTS acessos (
  jogador_id      INTEGER PRIMARY KEY REFERENCES jogadores(id) ON DELETE CASCADE,
  pin_hash        TEXT,
  pin_sal         TEXT,
  status          TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','aprovado','bloqueado')),
  papel           TEXT NOT NULL DEFAULT 'jogador'  CHECK (papel IN ('jogador','admin')),
  tentativas      INTEGER NOT NULL DEFAULT 0,
  travado_ate     TEXT,
  solicitado_em   TEXT,
  aprovado_em     TEXT,
  ultimo_acesso   TEXT
);

CREATE TABLE IF NOT EXISTS sessoes (
  token_hash      TEXT PRIMARY KEY,
  jogador_id      INTEGER NOT NULL REFERENCES jogadores(id) ON DELETE CASCADE,
  criado_em       TEXT NOT NULL DEFAULT (datetime('now')),
  expira_em       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessoes_jogador ON sessoes(jogador_id);

CREATE TABLE IF NOT EXISTS log_acessos (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  jogador_id      INTEGER REFERENCES jogadores(id) ON DELETE SET NULL,
  evento          TEXT NOT NULL,               -- pin_criado, entrou, pin_errado, aprovado, resetado, bloqueado...
  quando          TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Jogos e participações ----------------------------------------------------
CREATE TABLE IF NOT EXISTS jogos (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  data            TEXT NOT NULL UNIQUE,        -- AAAA-MM-DD
  status          TEXT NOT NULL DEFAULT 'finalizado' CHECK (status IN ('escalado','finalizado')),
  obs             TEXT,
  criado_em       TEXT NOT NULL DEFAULT (datetime('now')),
  atualizado_em   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS participacoes (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  jogo_id         INTEGER NOT NULL REFERENCES jogos(id) ON DELETE CASCADE,
  jogador_id      INTEGER NOT NULL REFERENCES jogadores(id),
  time            TEXT NOT NULL CHECK (time IN ('Azul','Verde')),
  goleiro         INTEGER NOT NULL DEFAULT 0,
  camisa          INTEGER,
  gols            INTEGER NOT NULL DEFAULT 0,
  gols_contra     INTEGER NOT NULL DEFAULT 0,
  advertencia     INTEGER NOT NULL DEFAULT 0,
  ordem           INTEGER NOT NULL DEFAULT 0,
  UNIQUE (jogo_id, jogador_id)
);
CREATE INDEX IF NOT EXISTS idx_part_jogador ON participacoes(jogador_id);

-- Sorteio --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS regras_sorteio (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  jogador1_id     INTEGER NOT NULL REFERENCES jogadores(id) ON DELETE CASCADE,
  jogador2_id     INTEGER NOT NULL REFERENCES jogadores(id) ON DELETE CASCADE,
  regra           TEXT NOT NULL CHECK (regra IN ('nunca_juntos','sempre_juntos')),
  obs             TEXT
);

-- Votação pós-jogo (fase 2) -------------------------------------------------
CREATE TABLE IF NOT EXISTS votos (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  jogo_id         INTEGER NOT NULL REFERENCES jogos(id) ON DELETE CASCADE,
  votante_id      INTEGER NOT NULL REFERENCES jogadores(id),
  avaliado_id     INTEGER NOT NULL REFERENCES jogadores(id),
  nota            INTEGER NOT NULL CHECK (nota BETWEEN 1 AND 5),
  criado_em       TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (jogo_id, votante_id, avaliado_id),
  CHECK (votante_id <> avaliado_id)
);

-- Atributos dos cards (fase 3) ----------------------------------------------
CREATE TABLE IF NOT EXISTS ciclos_atributos (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  inicio          TEXT NOT NULL,
  fim             TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto','fechado'))
);

CREATE TABLE IF NOT EXISTS avaliacoes_atributos (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  ciclo_id        INTEGER NOT NULL REFERENCES ciclos_atributos(id) ON DELETE CASCADE,
  votante_id      INTEGER NOT NULL REFERENCES jogadores(id),
  avaliado_id     INTEGER NOT NULL REFERENCES jogadores(id),
  atributo        TEXT NOT NULL,
  nota            INTEGER NOT NULL CHECK (nota BETWEEN 1 AND 5),
  UNIQUE (ciclo_id, votante_id, avaliado_id, atributo)
);

-- Histórico da nota geral (overall) por rodada ------------------------------
CREATE TABLE IF NOT EXISTS notas_historico (
  jogador_id      INTEGER NOT NULL REFERENCES jogadores(id) ON DELETE CASCADE,
  jogo_id         INTEGER NOT NULL REFERENCES jogos(id) ON DELETE CASCADE,
  overall         REAL NOT NULL,
  detalhe         TEXT,                        -- JSON com as partes do cálculo
  PRIMARY KEY (jogador_id, jogo_id)
);

-- Configurações ajustáveis ---------------------------------------------------
CREATE TABLE IF NOT EXISTS config (
  chave           TEXT PRIMARY KEY,
  valor           TEXT NOT NULL,
  descricao       TEXT
);

INSERT OR IGNORE INTO config (chave, valor, descricao) VALUES
  ('min_presenca',            '0.30', 'Mínimo de presença (fração dos jogos) para concorrer nos rankings'),
  ('peso_votacao',            '0.60', 'Peso da votação na nota geral'),
  ('peso_numeros',            '0.40', 'Peso dos números dos jogos na nota geral'),
  ('rodadas_media',           '6',    'Rodadas consideradas na média da nota'),
  ('variacao_max_rodada',     '3',    'Variação máxima da nota geral por rodada (pontos)'),
  ('votacao_prazo_horas',     '48',   'Horas que a votação fica aberta após o jogo'),
  ('descartar_extremos',      '1',    'Descartar a maior e a menor nota de cada jogador (1 = sim)'),
  ('descartar_extremos_min',  '5',    'Mínimo de votos para descartar os extremos'),
  ('revisao_atributos_meses', '3',    'Periodicidade da revisão de atributos e potes (meses)'),
  ('qtd_potes',               '3',    'Quantidade de potes do sorteio');
