-- Foto do grupo antes do jogo: uma por jogo, visível para todos; quem envia precisa da permissão foto_jogo
CREATE TABLE IF NOT EXISTS fotos_jogo (
  jogo_id INTEGER PRIMARY KEY REFERENCES jogos(id) ON DELETE CASCADE,
  mime TEXT NOT NULL, dados TEXT NOT NULL, por_id INTEGER, atualizado_em TEXT NOT NULL
);
UPDATE perfis SET permissoes = json_insert(permissoes, '$[#]', 'foto_jogo')
 WHERE sistema = 'organizador' AND NOT EXISTS (SELECT 1 FROM json_each(perfis.permissoes) WHERE value = 'foto_jogo');
