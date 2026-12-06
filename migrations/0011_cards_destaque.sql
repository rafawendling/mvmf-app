-- Cards: por enquanto só "destaque" e "padrão"; as 4 faixas (bronze, prata, ouro, destaque) ficam para depois
INSERT OR IGNORE INTO config (chave, valor, descricao) VALUES
  ('cards_faixas', '0', 'Cores dos cards: 0 = padrão (azul/verde) + destaque; 1 = bronze, prata, ouro e destaque');
