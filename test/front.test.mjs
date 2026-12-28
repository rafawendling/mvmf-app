// Os scripts do front dividem o mesmo escopo global: um nome repetido derruba o script inteiro no navegador.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("scripts do front não repetem nomes globais", () => {
  const html = fs.readFileSync("public/index.html", "utf8");
  const arqs = [...html.matchAll(/<script src="\/(js\/[^"]+)"/g)].map(m => "public/" + m[1]);
  assert.ok(arqs.length >= 5);
  const vistos = {};
  for (const a of arqs) for (const m of fs.readFileSync(a, "utf8").matchAll(/^(?:async\s+)?(?:function\s+([A-Za-z_$][\w$]*)|(?:const|let|var|class)\s+([A-Za-z_$][\w$]*))/gm)) {
    const n = m[1] || m[2]; (vistos[n] ||= []).push(a);
  }
  const rep = Object.entries(vistos).filter(([, v]) => v.length > 1);
  assert.deepEqual(rep, [], "nomes repetidos: " + JSON.stringify(rep));
});

test("Registro: todo tipo de evento vira texto, sem quebrar a tela", () => {
  const js = fs.readFileSync("public/js/app.js", "utf8");
  const fn = js.match(/^function textoRegistro\(ev\) \{[\s\S]*?^\}/m)[0];
  const texto = new Function("esc", fn + "; return textoRegistro;")(s => s);
  const casos = {
    entrou: "entrou", aviso: "enviou um aviso ao grupo", "fin:pix": "mudou o Pix", "fin:cancelou:pagamento": "cancelou um lançamento",
    "foto-jogo:12": "enviou a foto de um jogo", "foto-jogo-excluida:12": "removeu a foto de um jogo", "perfil:2": "mudou de perfil",
    "lembrete-lista:2026-12-26": "lembrou quem não respondeu a lista",
    "sem-jogo:marcou:2026-12-26": "marcou que não tem jogo em 26/12/2026", "sem-jogo:desfez:2026-12-26": "voltou a ter jogo em 26/12/2026",
    "jogo:lancou:realizado:2026-12-26": "lançou o resultado de 26/12/2026", "jogo:excluiu:2026-12-26": "excluiu o jogo de 26/12/2026",
    "placar:encerrou:2026-12-26": "encerrou o jogo de 26/12/2026 pelo placar",
    "churrasco:fechou:2026-12-26:caixa": "fechou a conta do churrasco de 26/12/2026", "evento-novo": "evento-novo",
  };
  for (const [ev, esperado] of Object.entries(casos)) assert.equal(texto(ev), esperado);
});
