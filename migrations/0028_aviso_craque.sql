-- Aviso do craque da rodada: automático ou enviado pelo admin (padrão desligado)
INSERT OR IGNORE INTO config (chave, valor, descricao) VALUES
  ('notif_craque_automatico', '0', 'Aviso do craque sai sozinho quando a votação encerra');
