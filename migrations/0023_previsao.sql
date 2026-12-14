-- Previsão do tempo (Open-Meteo), local do jogo e agenda
INSERT OR IGNORE INTO config (chave, valor, descricao) VALUES
  ('modulo_previsao', '1', 'Previsão do tempo do jogo'),
  ('previsao_dias', '3', 'Mostrar a previsão a partir de quantos dias antes do jogo'),
  ('previsao_alerta_chuva', '70', 'Avisar o organizador se a chance de chuva passar deste %'),
  ('modulo_agenda', '1', 'Botão Adicionar ao calendário'),
  ('jogo_local', '', 'Local do jogo'),
  ('jogo_lat', '', 'Latitude do local do jogo'),
  ('jogo_lon', '', 'Longitude do local do jogo');
