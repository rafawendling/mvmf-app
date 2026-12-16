import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync("public/js/campo.js", "utf8") + ";this.montarFormacao = montarFormacao;", ctx);
const j = (nome, pos1, pos2 = null) => ({ nome, pos1, pos2 });
const nomes = f => JSON.parse(JSON.stringify(f.filas.map(l => l.map(v => v.j ? v.j.nome : "-"))));

test("campo: 1-3-2-1 com posição principal e secundária", () => {
  const f = ctx.montarFormacao([j("At", "Atacante"), j("M1", "Meio ofensivo"), j("M2", "Meio defensivo"), j("Df", "Defesa"), j("A1", "Ala"), j("A2", "Defesa", "Ala")]);
  assert.equal(f.nome, "1-3-2-1");
  assert.deepEqual(nomes(f)[2], ["At"]);
  assert.equal(nomes(f)[0][1], "Df");
});
test("campo: sem alas cai numa formação alternativa", () => {
  const f = ctx.montarFormacao([j("At", "Atacante"), j("M1", "Meio ofensivo"), j("M2", "Meio defensivo"), j("M3", "Defesa", "Meio defensivo"), j("D1", "Defesa"), j("D2", "Defesa")]);
  assert.equal(f.nome, "1-2-3-1");
});
test("campo: três meias em triângulo (defensivo atrás ou ofensivo adiantado)", () => {
  vm.runInContext("this.tri = trianguloMeias;", ctx);
  const m = (...js) => js.map(x => ({ tipo: "MEIO", j: x }));
  let t = ctx.tri(m(j("A", "Meio ofensivo"), j("B", "Meio defensivo"), j("C", "Meio ofensivo")));
  assert.ok(t[1].y > t[0].y && t[0].y === t[2].y);            // B (defensivo) atrás
  t = ctx.tri(m(j("A", "Meio ofensivo"), j("B", "Meio ofensivo", "Atacante"), j("C", "Meio ofensivo")));
  assert.ok(t[1].y < t[0].y && t[0].y === t[2].y);            // B adiantado
});
test("campo: sempre 7 — sobra vai para o banco, falta deixa vaga vazia", () => {
  const oito = ctx.montarFormacao([j("At", "Atacante"), j("At2", "Atacante"), j("M1", "Meio ofensivo"), j("M2", "Meio defensivo"), j("Df", "Defesa"), j("A1", "Ala"), j("A2", "Ala"), j("X", null)]);
  assert.equal(oito.filas.flat().filter(v => v.j).length, 6);
  assert.equal(oito.sobra.length, 2);
  const cinco = ctx.montarFormacao([j("At", "Atacante"), j("M1", "Meio ofensivo"), j("Df", "Defesa"), j("A1", "Ala"), j("A2", "Ala")]);
  assert.equal(cinco.nome, "1-3-2-1");
  assert.equal(cinco.filas.flat().filter(v => !v.j).length, 1);
});
