"""Gera migrations/0002_dados_2026.sql a partir de dados/importacao_2026.json.

Uso:  python3 scripts/gerar_seed.py
O SQL usa json_each para caber em poucos comandos (limite de consultas do plano gratuito do D1).
"""
import json
from collections import defaultdict
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
dados = json.loads((RAIZ / "dados" / "importacao_2026.json").read_text(encoding="utf-8"))


def lit(obj):
    return "'" + json.dumps(obj, ensure_ascii=False, separators=(",", ":")).replace("'", "''") + "'"


def num(v):
    v = str(v or "").strip()
    return int(v) if v.isdigit() else None


# Quem só jogou no gol em 2026 entra com Goleiro como posição principal
contagem = defaultdict(lambda: [0, 0])
for l in dados["lancamentos"]:
    contagem[l["jogador"]][0 if l["goleiro"] else 1] += 1
jogadores = [[j["nome"], j["tipo"], "Goleiro" if contagem[j["nome"]][0] and not contagem[j["nome"]][1] else None]
             for j in dados["jogadores"]]

por_data = defaultdict(list)
for l in dados["lancamentos"]:
    por_data[l["data"]].append(l)
jogos = [[d, next((l["obs"] for l in por_data[d] if l.get("obs")), None)] for d in sorted(por_data)]

parts = []
for d in sorted(por_data):
    ordem = 0
    for time in ("Azul", "Verde"):
        for l in sorted((x for x in por_data[d] if x["time"] == time), key=lambda x: 0 if x["goleiro"] else 1):
            ordem += 1
            parts.append([d, time, l["jogador"], 1 if l["goleiro"] else 0, num(l["camisa"]), num(l["gols"]) or 0,
                          num(l["gc"]) or 0, 1 if l["adv"] else 0, ordem])

sql = f"""-- Importação dos jogos de 2026 (gerado por scripts/gerar_seed.py — não editar à mão)
INSERT OR IGNORE INTO jogadores (nome, tipo, pos_principal)
SELECT value->>0, value->>1, value->>2 FROM json_each({lit(jogadores)});

INSERT OR IGNORE INTO jogos (data, status, obs)
SELECT value->>0, 'finalizado', value->>1 FROM json_each({lit(jogos)});

INSERT OR IGNORE INTO participacoes (jogo_id, jogador_id, time, goleiro, camisa, gols, gols_contra, advertencia, ordem)
SELECT (SELECT id FROM jogos WHERE data = value->>0), (SELECT id FROM jogadores WHERE nome = value->>2),
       value->>1, value->>3, value->>4, value->>5, value->>6, value->>7, value->>8
  FROM json_each({lit(parts)});
"""
saida = RAIZ / "migrations" / "0002_dados_2026.sql"
saida.write_text(sql, encoding="utf-8")
print(f"{saida.name}: {len(jogadores)} jogadores, {len(jogos)} jogos, {len(parts)} participações, {len(sql)//1024} KB")
