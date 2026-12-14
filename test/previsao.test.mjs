import test from "node:test";
import assert from "node:assert/strict";
import worker, { proximaDataJogo } from "../src/index.js";
import { criarD1 } from "./d1-local.mjs";

test("previsão: local, previsão no horário do jogo, calendário e alerta de chuva", async () => {
  const DB = criarD1();
  const env = { DB, ADMIN_CELULARES: "51 99999-0000", SEGREDO: "t", ASSETS: { fetch: () => new Response("") } };
  const chamar = async (m, c, d, ck = "") => {
    const r = await worker.fetch(new Request("http://x" + c, { method: m, headers: { "content-type": "application/json", cookie: ck }, body: d ? JSON.stringify(d) : undefined }), env, { waitUntil() {} });
    const sc = r.headers.get("set-cookie"); const t = r.headers.get("content-type") || "";
    return { status: r.status, corpo: t.includes("json") ? await r.json() : await r.text(), cookie: sc ? sc.split(";")[0] : null, h: r.headers };
  };
  const livres = (await chamar("POST", "/api/auth/celular", { celular: "51999990000" })).corpo.jogadores;
  await chamar("POST", "/api/auth/vincular", { celular: "51999990000", jogador_id: livres.find(j => j.nome === "Rafael").id });
  const adm = (await chamar("POST", "/api/auth/criar-pin", { celular: "51999990000", pin: "1234" })).cookie;
  const pedidos = [];
  const orig = globalThis.fetch;
  globalThis.fetch = async (u) => {
    pedidos.push(String(u));
    if (String(u).includes("nominatim")) return Response.json([{ display_name: "Arena X, Canoas, RS, Brasil", lat: "-29.9", lon: "-51.18" }]);
    if (String(u).includes("api.open-meteo.com")) {
      const time = [...Array(24).keys()].map(h => `x${h}`);
      return Response.json({ hourly: { time, temperature_2m: time.map((_, h) => 20 + h / 2), precipitation_probability: time.map((_, h) => h === 9 ? 80 : 10),
        weather_code: time.map(() => 61), wind_speed_10m: time.map(() => 12) } });
    }
    return new Response("", { status: 404 });
  };
  try {
    let r = await chamar("GET", "/api/admin/local?q=Arena X Canoas", null, adm);
    assert.equal(r.corpo.locais[0].lat, -29.9);
    await chamar("PUT", "/api/admin/local", { nome: "Arena X, Canoas", lat: -29.9, lon: -51.18 }, adm);
    // jogo daqui a pouco: hoje + 1 dia (o dia da semana é configurável)
    const amanha = new Date(Date.now() - 3 * 3600000 + 86400000);
    await DB.prepare("UPDATE config SET valor = ? WHERE chave = 'jogo_dia'").bind(String(amanha.getUTCDay())).run();
    r = await chamar("GET", "/api/previsao", null, adm);
    assert.equal(r.corpo.previsao.temp, 24);           // 08:00
    assert.equal(r.corpo.previsao.chuva, 80);          // pior hora entre 8h e 10h
    assert.equal(r.corpo.previsao.texto, "Chuva fraca");
    assert.ok(pedidos.some(u => u.includes("latitude=-29.9")));
    assert.equal((await chamar("GET", "/api/previsao")).status, 401);
    // horário salvo pela tela de configurações
    await chamar("PUT", "/api/admin/config", { jogo_hora: "9:30" }, adm);
    assert.equal((await DB.prepare("SELECT valor FROM config WHERE chave = 'jogo_hora'").first()).valor, "09:30");
    await chamar("PUT", "/api/admin/config", { presenca_fecha_hora: "16" }, adm);
    assert.equal((await DB.prepare("SELECT valor FROM config WHERE chave = 'presenca_fecha_hora'").first()).valor, "16:00");
    await chamar("PUT", "/api/admin/config", { jogo_hora: "08:00" }, adm);
    // calendário
    r = await chamar("GET", "/api/agenda.ics");
    assert.match(r.corpo, /RRULE:FREQ=WEEKLY;BYDAY=/);
    assert.match(r.corpo, /LOCATION:Arena X\\, Canoas/);
    // alerta de chuva: só uma vez, só para quem organiza
    await chamar("POST", "/api/push/inscrever", { endpoint: "https://push.exemplo/a", keys: { p256dh: "BAAA", auth: "AAAA" } }, adm);
    const t = []; await worker.scheduled({}, env, { waitUntil: p => t.push(p) }); await Promise.all(t);
    const ja = await DB.prepare("SELECT chave FROM notif_enviadas WHERE chave LIKE 'chuva:%'").all();
    assert.equal(ja.results.length, 1);
  } finally { globalThis.fetch = orig; }
});
