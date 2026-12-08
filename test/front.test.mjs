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
