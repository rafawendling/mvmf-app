-- Regras "preferencialmente separados/juntos": seguidas sempre que não desequilibrarem os times
CREATE TABLE regras_sorteio_nova (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  jogador1_id     INTEGER NOT NULL REFERENCES jogadores(id) ON DELETE CASCADE,
  jogador2_id     INTEGER NOT NULL REFERENCES jogadores(id) ON DELETE CASCADE,
  regra           TEXT NOT NULL CHECK (regra IN ('nunca_juntos','sempre_juntos','pref_separados','pref_juntos')),
  obs             TEXT
);
INSERT INTO regras_sorteio_nova (id, jogador1_id, jogador2_id, regra, obs) SELECT id, jogador1_id, jogador2_id, regra, obs FROM regras_sorteio;
DROP TABLE regras_sorteio;
ALTER TABLE regras_sorteio_nova RENAME TO regras_sorteio;
INSERT OR IGNORE INTO config (chave, valor, descricao) VALUES
  ('peso_regra_preferencial', '1.5', 'Regra preferencial: quanto de diferença de força (notas 1–5) vale a pena aceitar para segui-la');
