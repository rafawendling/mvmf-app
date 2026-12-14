-- Presença pelo app: cada um confirma se vai; vagas, prazos e fila de espera
CREATE TABLE IF NOT EXISTS listas_presenca (
  data            TEXT PRIMARY KEY,        -- dia do jogo (AAAA-MM-DD)
  vagas_linha     INTEGER,
  vagas_gol       INTEGER,
  abre_em         TEXT,                    -- ISO (UTC); NULL = padrão da configuração
  prioridade_ate  TEXT,
  fecha_em        TEXT,
  obs             TEXT
);
CREATE TABLE IF NOT EXISTS presencas (
  data        TEXT NOT NULL,
  jogador_id  INTEGER NOT NULL REFERENCES jogadores(id) ON DELETE CASCADE,
  vai         INTEGER NOT NULL,            -- 1 = vou, 0 = não vou
  no_gol      INTEGER NOT NULL DEFAULT 0,  -- confirmou como goleiro
  quando      TEXT NOT NULL,               -- hora da confirmação (define a ordem e a fila)
  por_id      INTEGER,                     -- quem marcou (se foi o organizador)
  PRIMARY KEY (data, jogador_id)
);
INSERT OR IGNORE INTO config (chave, valor, descricao) VALUES
  ('modulo_presenca', '1', 'Presença pelo app ligada'),
  ('presenca_auto', '1', 'A lista abre sozinha toda semana'),
  ('presenca_vagas_linha', '16', 'Vagas na linha'),
  ('presenca_vagas_gol', '2', 'Vagas de goleiro'),
  ('presenca_abre_dias', '5', 'Lista abre N dias antes do jogo'),
  ('presenca_abre_hora', '12:00', 'Hora em que a lista abre'),
  ('presenca_prioridade_dias', '2', 'Prioridade dos fixos até N dias antes'),
  ('presenca_prioridade_hora', '20:00', 'Hora do fim da prioridade dos fixos'),
  ('presenca_fecha_dias', '1', 'Lista fecha N dias antes do jogo'),
  ('presenca_fecha_hora', '20:00', 'Hora em que a lista fecha'),
  ('jogo_dia', '6', 'Dia da semana do jogo (0 = domingo, 6 = sábado)'),
  ('jogo_hora', '08:00', 'Horário de início do jogo'),
  ('jogo_duracao', '2', 'Duração do jogo em horas'),
  ('fuso_horas', '-3', 'Fuso horário (Brasília = -3)');
