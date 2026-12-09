-- Reabrir a avaliação de atributos: guarda o resultado do encerramento para os cards não mudarem enquanto ela está reaberta
CREATE TABLE IF NOT EXISTS atributos_encerrados (
  ciclo_id    INTEGER NOT NULL REFERENCES ciclos_atributos(id) ON DELETE CASCADE,
  votante_id  INTEGER NOT NULL,
  avaliado_id INTEGER NOT NULL,
  atributo    TEXT NOT NULL,
  nota        INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_atrib_enc ON atributos_encerrados (ciclo_id);
