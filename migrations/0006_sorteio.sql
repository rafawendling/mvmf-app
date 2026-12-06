-- Sorteio: titular/reserva na escalação e jogadores de linha por time
ALTER TABLE participacoes ADD COLUMN titular INTEGER;
INSERT OR IGNORE INTO config (chave, valor, descricao) VALUES
  ('jogadores_linha', '6', 'Jogadores de linha em campo por time (fora o goleiro)');
