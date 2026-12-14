-- Perfis de acesso: cada acesso aponta para um perfil com uma lista de permissões.
-- O perfil 'admin' (sistema) pode tudo; 'visitante' vale para quem não entrou no app.
CREATE TABLE IF NOT EXISTS perfis (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  nome        TEXT NOT NULL,
  icone       TEXT,
  sistema     TEXT UNIQUE,                 -- admin, tesoureiro, organizador, jogador, visitante (NULL = criado pelo admin)
  permissoes  TEXT NOT NULL DEFAULT '[]',  -- JSON com as chaves de permissão
  ordem       INTEGER NOT NULL DEFAULT 50
);
INSERT OR IGNORE INTO perfis (nome, icone, sistema, ordem, permissoes) VALUES
  ('Administrador', '👑', 'admin', 1, '[]'),
  ('Tesoureiro', '💰', 'tesoureiro', 2, '["estatisticas","cards","foto_propria","presenca_confirmar","votar","fin_propria","fin_caixa","fin_todos","fin_lancar"]'),
  ('Organizador do jogo', '📋', 'organizador', 3, '["estatisticas","cards","foto_propria","presenca_confirmar","presenca_gerenciar","sorteio","placar_vivo","lancar_jogos","votar","fin_propria","fin_caixa"]'),
  ('Jogador', '⚽', 'jogador', 4, '["estatisticas","cards","foto_propria","presenca_confirmar","votar","fin_propria","fin_caixa"]'),
  ('Visitante', '👀', 'visitante', 99, '["estatisticas"]');

ALTER TABLE acessos ADD COLUMN perfil_id INTEGER REFERENCES perfis(id);
UPDATE acessos SET perfil_id = (SELECT id FROM perfis WHERE sistema = CASE WHEN acessos.papel = 'admin' THEN 'admin' ELSE 'jogador' END);
