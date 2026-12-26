-- Dias em que não vai ter jogo: a lista não abre e o próximo jogo passa para a semana seguinte
CREATE TABLE IF NOT EXISTS dias_sem_jogo (
  data       TEXT PRIMARY KEY,   -- AAAA-MM-DD
  motivo     TEXT,
  por_id     INTEGER REFERENCES jogadores(id) ON DELETE SET NULL,
  criado_em  TEXT NOT NULL
);
