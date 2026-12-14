-- Placar ao vivo: lances (gol, gol contra, assistência, defesa difícil), cronômetro do jogo e números por participação
ALTER TABLE participacoes ADD COLUMN assistencias INTEGER NOT NULL DEFAULT 0;
ALTER TABLE participacoes ADD COLUMN defesas INTEGER NOT NULL DEFAULT 0;
ALTER TABLE jogos ADD COLUMN vivo_inicio TEXT;
ALTER TABLE jogos ADD COLUMN vivo_acumulado INTEGER NOT NULL DEFAULT 0;
ALTER TABLE jogos ADD COLUMN vivo_ativo INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS lances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  jogo_id INTEGER NOT NULL REFERENCES jogos(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL CHECK (tipo IN ('gol','gol_contra','assistencia','defesa')),
  jogador_id INTEGER NOT NULL REFERENCES jogadores(id), time TEXT NOT NULL,
  minuto INTEGER NOT NULL DEFAULT 0, ref_id INTEGER, por_id INTEGER, criado_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS lances_jogo ON lances (jogo_id);
INSERT OR IGNORE INTO config (chave, valor, descricao) VALUES
  ('modulo_placar', '1', 'Placar ao vivo'),
  ('placar_assistencias', '1', 'Placar ao vivo: marcar assistências'),
  ('placar_defesas', '0', 'Placar ao vivo: marcar defesas difíceis');
