-- Regras especiais do sorteio informadas pelo administrador
INSERT INTO regras_sorteio (jogador1_id, jogador2_id, regra, obs)
SELECT a.id, b.id, 'nunca_juntos', NULL
  FROM jogadores a, jogadores b
 WHERE a.nome = 'Jair Misael' AND b.nome = 'Darci'
   AND NOT EXISTS (SELECT 1 FROM regras_sorteio r WHERE r.jogador1_id = a.id AND r.jogador2_id = b.id);
