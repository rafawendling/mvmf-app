-- Financeiro: mensalidades por pessoa (valor e situação mudam a partir de um mês), situação inicial, lançamentos e categorias
CREATE TABLE IF NOT EXISTS fin_categorias (
  id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL, tipo TEXT NOT NULL CHECK (tipo IN ('receita','despesa')),
  ativo INTEGER NOT NULL DEFAULT 1, UNIQUE (nome, tipo)
);
CREATE TABLE IF NOT EXISTS fin_mensalidades (
  id INTEGER PRIMARY KEY AUTOINCREMENT, jogador_id INTEGER NOT NULL REFERENCES jogadores(id) ON DELETE CASCADE,
  desde TEXT NOT NULL, valor REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'ativa' CHECK (status IN ('ativa','suspensa','encerrada')),
  UNIQUE (jogador_id, desde)
);
CREATE TABLE IF NOT EXISTS fin_saldos_iniciais (jogador_id INTEGER PRIMARY KEY REFERENCES jogadores(id) ON DELETE CASCADE, valor REAL NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS fin_lancamentos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo TEXT NOT NULL CHECK (tipo IN ('mensalidade','convidado','receita','despesa')),
  data TEXT NOT NULL, valor REAL NOT NULL, jogador_id INTEGER REFERENCES jogadores(id), categoria_id INTEGER REFERENCES fin_categorias(id),
  forma TEXT, descricao TEXT, pago INTEGER NOT NULL DEFAULT 1, vencimento TEXT,
  por_id INTEGER, criado_em TEXT NOT NULL, cancelado_em TEXT, cancelado_por INTEGER
);
CREATE INDEX IF NOT EXISTS fin_lanc_jogador ON fin_lancamentos (jogador_id);
INSERT OR IGNORE INTO fin_categorias (nome, tipo) VALUES
  ('Aluguel de quadra','despesa'), ('Uniformes','despesa'), ('Material esportivo','despesa'), ('Arbitragem','despesa'),
  ('Confraternização','despesa'), ('Taxas','despesa'), ('Eventos e rifas','despesa'), ('Outras despesas','despesa'),
  ('Patrocínio','receita'), ('Eventos e rifas','receita'), ('Uniformes','receita'), ('Outras receitas','receita');
INSERT OR IGNORE INTO config (chave, valor, descricao) VALUES
  ('modulo_financeiro', '1', 'Financeiro ligado'),
  ('fin_data_corte', '', 'Data da situação inicial do financeiro'),
  ('fin_caixa_inicial', '0', 'Saldo do caixa na data de corte'),
  ('fin_pix_chave', '', 'Chave Pix do time'),
  ('fin_pix_nome', '', 'Nome de quem recebe o Pix');
