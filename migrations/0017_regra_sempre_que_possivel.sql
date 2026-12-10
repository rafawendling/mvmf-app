-- Nova regra do sorteio: "sempre que possível separados" (sp_separados)
CREATE TABLE regras_sorteio_nova (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  jogador1_id     INTEGER NOT NULL REFERENCES jogadores(id) ON DELETE CASCADE,
  jogador2_id     INTEGER REFERENCES jogadores(id) ON DELETE CASCADE,   -- vazio nas regras de time fixo
  extra           TEXT,                                                  -- JSON com os demais ids do grupo
  regra           TEXT NOT NULL CHECK (regra IN ('nunca_juntos','sempre_juntos','sp_separados','pref_separados','pref_juntos',
                                                 'sempre_azul','sempre_verde','pref_azul','pref_verde','grupo_espalhado')),
  obs             TEXT
);
INSERT INTO regras_sorteio_nova (id, jogador1_id, jogador2_id, extra, regra, obs) SELECT id, jogador1_id, jogador2_id, extra, regra, obs FROM regras_sorteio;
DROP TABLE regras_sorteio;
ALTER TABLE regras_sorteio_nova RENAME TO regras_sorteio;
