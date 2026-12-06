-- Pé preferencial: aparece no card e serve de desempate no sorteio (canhotos divididos entre os times)
ALTER TABLE jogadores ADD COLUMN pe TEXT CHECK (pe IN ('Destro','Canhoto','Ambidestro'));
INSERT OR IGNORE INTO config (chave, valor, descricao) VALUES
  ('peso_pe', '0.6', 'Sorteio: peso para dividir os canhotos entre os times quando as notas estão parecidas (0 = ignorar)');
