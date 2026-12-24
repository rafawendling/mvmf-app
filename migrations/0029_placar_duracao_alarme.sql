-- Placar ao vivo: duração de cada tempo (padrão e por jogo) e alarme de fim de tempo
-- vivo_tempo_min: duração do tempo neste jogo (nulo = padrão da config)
-- vivo_aviso: segundos do tempo atual em que o alarme toca (nulo = duração; -1 = já parado, sem alarme)
ALTER TABLE jogos ADD COLUMN vivo_tempo_min INTEGER;
ALTER TABLE jogos ADD COLUMN vivo_aviso INTEGER;
INSERT OR IGNORE INTO config (chave, valor, descricao) VALUES
  ('placar_tempo_min', '20', 'Placar ao vivo: duração padrão de cada tempo (minutos)');
