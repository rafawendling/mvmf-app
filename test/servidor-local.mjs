// Servidor local para ver o app sem a Cloudflare:  npm run local  →  http://localhost:8787
// Usa o banco simulado (dados de 2026) e o celular de administrador 51 99999-0000.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../src/index.js";
import { criarD1 } from "./d1-local.mjs";

const PUB = join(dirname(fileURLToPath(import.meta.url)), "..", "public");
const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const PORTA = Number(process.env.PORT || 8787);

const env = {
  DB: criarD1(),
  ADMIN_CELULARES: process.env.ADMIN_CELULARES || "51999990000",
  SEGREDO: "local",
  ASSETS: {
    async fetch(req) {
      let p = new URL(req.url).pathname;
      if (p.endsWith("/")) p += "index.html";
      try { return new Response(await readFile(join(PUB, p)), { headers: { "content-type": TIPOS[extname(p)] || "application/octet-stream" } }); }
      catch { return new Response(await readFile(join(PUB, "index.html")), { headers: { "content-type": TIPOS[".html"] } }); }
    },
  },
};

http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const r = await worker.fetch(new Request(`http://localhost:${PORTA}${req.url}`, {
    method: req.method, headers: req.headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : body,
  }), env);
  const h = Object.fromEntries(r.headers);
  if (r.headers.get("set-cookie")) h["set-cookie"] = r.headers.get("set-cookie").replace("; Secure", "");
  res.writeHead(r.status, h);
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(PORTA, () => console.log(`MVMF local: http://localhost:${PORTA}  (admin: 51 99999-0000)`));
