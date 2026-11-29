/**
 * Il lettore di Reddit (ADR 0069) con un Chromium vero, su pagine di prova servite qui che imitano
 * quelle di Reddit: un thread con risposte da aprire, una pagina con il CAPTCHA, una comunità privata.
 * Il Chromium si avvia da sé con il suo profilo, e dopo le letture si chiude. Si salta senza browser.
 */

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { createServer as creaServerHttp } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { browserDiProva } from "../prove/browser-di-prova.ts";
import { LettoreReddit } from "./lettore-reddit.ts";

const disponibile = browserDiProva();
const eseguibile = disponibile?.eseguibile ?? (() => { try { return chromium.executablePath(); } catch { return undefined; } })();
const salta = eseguibile === undefined || !existsSync(eseguibile) ? "su questa macchina non c'è un browser per la prova" : false;

const THREAD = `<!doctype html><title>Getting rid of unified memory : r/prova</title><main>
<shreddit-post post-title="Getting rid of unified memory" author="After_Sweet" score="318" comment-count="3">
  <div slot="text-body"><p>tl;dr riscrivere l'RHI.</p></div>
</shreddit-post>
<shreddit-comment-tree>
  <shreddit-comment author="primo" depth="0" score="83"><div slot="comment"><p>Approccio migliore.</p></div>
    <shreddit-comment author="secondo" depth="1" score="18"><div slot="comment"><p>Sì.</p></div></shreddit-comment>
  </shreddit-comment>
  <faceplate-partial><button id="altre" onclick="this.closest('faceplate-partial').outerHTML='<shreddit-comment author=terzo depth=0 score=4><div slot=comment><p>Nascosto.</p></div></shreddit-comment>'">1 more reply</button></faceplate-partial>
</shreddit-comment-tree>
<button onclick="document.title='VOTATO'">Upvote</button></main>`;
const VERIFICA = `<!doctype html><title>Reddit - Prove your humanity</title><h1>Prove your humanity</h1><iframe src="/recaptcha/anchor"></iframe>`;
const PRIVATA = `<!doctype html><title>Reddit</title><main><h1>r/segreta is a private community</h1></main>`;

async function portaLibera(): Promise<number> {
  const server = createServer();
  await new Promise<void>((fatto) => server.listen(0, "127.0.0.1", fatto));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((fatto) => server.close(() => fatto()));
  return port;
}

test("il lettore avvia il suo Chromium, legge il thread aprendo le risposte, si ferma alla verifica e distingue una comunità privata", { skip: salta, timeout: 90_000 }, async (t) => {
  const sito = creaServerHttp((richiesta, risposta) => {
    const pagine: Record<string, string> = { "/r/prova/comments/abc/": THREAD, "/r/prova/comments/cap/": VERIFICA, "/r/segreta/comments/pri/": PRIVATA };
    const pagina = pagine[richiesta.url ?? ""];
    risposta.writeHead(pagina === undefined ? 404 : 200, { "content-type": "text/html; charset=utf-8" }).end(pagina ?? "no");
  });
  await new Promise<void>((fatto) => sito.listen(0, "127.0.0.1", fatto));
  t.after(() => sito.close());
  const base = `http://127.0.0.1:${(sito.address() as AddressInfo).port}`;
  const profilo = join(mkdtempSync(join(tmpdir(), "shinka-lettore-")), "chrome-reddit");
  const lettore = new LettoreReddit({
    eseguibile: eseguibile as string,
    profilo,
    porta: await portaLibera(),
    argomentiInPiu: ["--headless=new", ...(disponibile?.recinto === false ? ["--no-sandbox"] : [])],
    link: (testo) => (testo.startsWith(base) ? new URL(testo) : undefined),
    sulSito: (indirizzo) => indirizzo.startsWith(base),
    chiusuraMs: 60_000,
  });
  t.after(async () => {
    await lettore.chiudi();
    rmSync(join(profilo, ".."), { recursive: true, force: true });
  });
  assert.equal(lettore.preparato, false);

  const letto = await lettore.leggi(`${base}/r/prova/comments/abc/`, true);
  assert.equal(letto.esito, "letto", JSON.stringify(letto));
  assert.ok(letto.esito === "letto");
  assert.equal(lettore.preparato, true, "il profilo resta per la prossima volta");
  assert.equal(letto.titolo, "Getting rid of unified memory");
  assert.equal(letto.comunita, "prova");
  assert.equal(letto.punti, 318);
  assert.equal(letto.corpo, "tl;dr riscrivere l'RHI.");
  assert.deepEqual(letto.commenti.map((c) => [c.autore, c.livello, c.testo]), [["primo", 0, "Approccio migliore."], ["secondo", 1, "Sì."], ["terzo", 0, "Nascosto."]]);
  assert.equal(letto.parziale, false);

  // Senza commenti: solo il post, e le risposte restano chiuse.
  const soloPost = await lettore.leggi(`${base}/r/prova/comments/abc/`, false);
  assert.ok(soloPost.esito === "letto" && soloPost.commenti.length === 0);

  const privata = await lettore.leggi(`${base}/r/segreta/comments/pri/`, true);
  assert.deepEqual(privata, { esito: "non-accessibile", motivo: "Reddit non mostra il thread: «r/segreta is a private community»." });

  const verifica = await lettore.leggi(`${base}/r/prova/comments/cap/`, false);
  assert.equal(verifica.esito, "serve-il-proprietario");
  assert.match((verifica as { motivo: string }).motivo, /Prove your humanity/);

  // Un link che non è un thread non apre nulla.
  assert.deepEqual(await lettore.leggi("https://esempio.it/", false), { esito: "guasto", motivo: "Il link non è quello di un thread Reddit." });

  // Chiuso, la lettura dopo lo riavvia da sé.
  await lettore.chiudi();
  const dopo = await lettore.leggi(`${base}/r/prova/comments/abc/`, false);
  assert.equal(dopo.esito, "letto");
});
