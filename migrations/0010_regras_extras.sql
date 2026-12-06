-- Mais regras do sorteio: time fixo (1 jogador), grupo (3 ou mais) e opções gerais (desligadas)
CREATE TABLE regras_sorteio_nova (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  jogador1_id     INTEGER NOT NULL REFERENCES jogadores(id) ON DELETE CASCADE,
  jogador2_id     INTEGER REFERENCES jogadores(id) ON DELETE CASCADE,   -- vazio nas regras de time fixo
  extra           TEXT,                                                  -- JSON com os demais ids do grupo
  regra           TEXT NOT NULL CHECK (regra IN ('nunca_juntos','sempre_juntos','pref_separados','pref_juntos',
                                                 'sempre_azul','sempre_verde','pref_azul','pref_verde','grupo_espalhado')),
  obs             TEXT
);
INSERT INTO regras_sorteio_nova (id, jogador1_id, jogador2_id, regra, obs) SELECT id, jogador1_id, jogador2_id, regra, obs FROM regras_sorteio;
DROP TABLE regras_sorteio;
ALTER TABLE regras_sorteio_nova RENAME TO regras_sorteio;
INSERT OR IGNORE INTO config (chave, valor, descricao) VALUES
  ('rodizio_banco',        '0', 'Rodízio do banco: quem foi reserva no jogo anterior começa como titular (1 = ligado)'),
  ('dividir_convidados',   '0', 'Espalhar os convidados entre os dois times (0 = desligado; 1 = peso normal)'),
  ('equilibrar_atributos', '0', 'Equilibrar também cada atributo (velocidade, defesa...) entre os times (0 = desligado; 1 = peso normal)');
