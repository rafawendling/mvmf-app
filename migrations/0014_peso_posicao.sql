-- Sorteio: peso do equilíbrio de posições (cada jogador sobrando numa posição custa isso, em pontos de nota 1–5)
INSERT OR IGNORE INTO config (chave, valor, descricao) VALUES
  ('peso_posicao', '1.2', 'Sorteio: peso do equilíbrio de posições (meio defensivo e ofensivo só se misturam quando não há par)');
