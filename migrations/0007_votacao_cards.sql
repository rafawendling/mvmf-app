-- Fases 3 e 4: votação depois do jogo, ciclos de atributos, fotos e cards
ALTER TABLE jogos ADD COLUMN votacao_ate TEXT;   -- fim da votação (ISO). NULL = sem votação

CREATE TABLE IF NOT EXISTS fotos (
  jogador_id    INTEGER PRIMARY KEY REFERENCES jogadores(id) ON DELETE CASCADE,
  mime          TEXT NOT NULL,
  dados         TEXT NOT NULL,                  -- imagem em base64 (já reduzida no celular)
  atualizado_em TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_votos_jogo ON votos (jogo_id);
CREATE INDEX IF NOT EXISTS idx_aval_ciclo ON avaliacoes_atributos (ciclo_id);

INSERT OR IGNORE INTO config (chave, valor, descricao) VALUES
  ('peso_atributos',      '0.5', 'Dentro da votação: peso dos atributos (o resto são as notas das rodadas)'),
  ('faixa_prata',         '65',  'Nota geral mínima do card prata'),
  ('faixa_ouro',          '75',  'Nota geral mínima do card ouro'),
  ('faixa_destaque',      '85',  'Nota geral mínima do card destaque'),
  ('cards_publicos',      '0',   'Cards visíveis para todos (1) ou só para o administrador (0)'),
  ('ciclo_prazo_dias',    '7',   'Dias que a avaliação de atributos fica aberta'),
  ('votacao_automatica',  '1',   'Abrir a votação sozinha ao finalizar o jogo (1 = sim)'),
  ('votos_min',           '3',   'Mínimo de votos para uma nota (da rodada ou de atributo) contar — protege o anonimato');
