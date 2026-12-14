-- Destaques da rodada (artilheiro e paredão) e recordes/conquistas: liga/desliga
INSERT OR IGNORE INTO config (chave, valor, descricao) VALUES
  ('modulo_destaques', '1', 'Artilheiro e paredão da rodada'),
  ('modulo_recordes', '1', 'Recordes do grupo e conquistas na ficha');
