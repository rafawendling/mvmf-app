-- Nota geral: atributos pesam conforme a posição principal (ex.: finalização pesa mais para atacante)
INSERT OR IGNORE INTO config (chave, valor, descricao) VALUES
  ('atributos_por_posicao', '1', 'Nota geral: atributos com peso por posição (1) ou todos iguais (0)');
