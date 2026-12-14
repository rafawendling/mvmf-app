-- Notificações (Web Push): inscrições por celular, preferências por pessoa, fila de envio e controle do que já foi avisado
CREATE TABLE IF NOT EXISTS chaves (nome TEXT PRIMARY KEY, valor TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS push_inscricoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  jogador_id INTEGER NOT NULL REFERENCES jogadores(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
  aparelho TEXT, criado_em TEXT NOT NULL, ultimo_ok TEXT
);
CREATE TABLE IF NOT EXISTS notif_prefs (jogador_id INTEGER PRIMARY KEY REFERENCES jogadores(id) ON DELETE CASCADE, prefs TEXT NOT NULL DEFAULT '{}');
CREATE TABLE IF NOT EXISTS notif_fila (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  inscricao_id INTEGER NOT NULL REFERENCES push_inscricoes(id) ON DELETE CASCADE,
  mensagem TEXT NOT NULL, criado_em TEXT NOT NULL, tentativas INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS notif_enviadas (chave TEXT PRIMARY KEY, quando TEXT NOT NULL);
INSERT OR IGNORE INTO config (chave, valor, descricao) VALUES
  ('modulo_notificacoes', '1', 'Notificações ligadas'),
  ('notif_lembrete_presenca_horas', '26', 'Lembrete de presença: horas antes de a lista fechar'),
  ('notif_lembrete_voto_horas', '12', 'Lembrete de votar: horas antes de a votação fechar');
UPDATE perfis SET permissoes = json_insert(permissoes, '$[#]', 'avisos')
 WHERE sistema = 'organizador' AND NOT EXISTS (SELECT 1 FROM json_each(perfis.permissoes) WHERE value = 'avisos');
