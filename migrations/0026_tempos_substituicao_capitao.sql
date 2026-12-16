-- Placar ao vivo: 1º/2º tempo, substituições (opcional) e capitão do time
ALTER TABLE jogos ADD COLUMN vivo_etapa TEXT NOT NULL DEFAULT '1T';
ALTER TABLE jogos ADD COLUMN vivo_seg1 INTEGER NOT NULL DEFAULT 0;
ALTER TABLE lances ADD COLUMN tempo INTEGER NOT NULL DEFAULT 1;
ALTER TABLE participacoes ADD COLUMN em_campo INTEGER;
ALTER TABLE participacoes ADD COLUMN capitao INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS substituicoes (id INTEGER PRIMARY KEY AUTOINCREMENT, jogo_id INTEGER NOT NULL REFERENCES jogos(id) ON DELETE CASCADE, time TEXT NOT NULL, sai_id INTEGER NOT NULL, entra_id INTEGER NOT NULL, tempo INTEGER NOT NULL DEFAULT 1, minuto INTEGER NOT NULL DEFAULT 0, por_id INTEGER, criado_em TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS substituicoes_jogo ON substituicoes (jogo_id);
INSERT OR IGNORE INTO config (chave, valor, descricao) VALUES ('placar_substituicao', '0', 'Placar ao vivo: substituições (em campo e banco)');
