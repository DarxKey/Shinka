import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { letturaDellaPaginaReddit, linkReddit } from "../protocollo/reddit.ts";
import { browserDiProva } from "./browser-di-prova.ts";

const disponibile = browserDiProva();

test("la lettura Reddit apre solo altre risposte del thread e si ferma davanti a un blocco", {
  skip: disponibile === undefined ? "su questa macchina non c'è un browser per la prova" : false,
  timeout: 30_000,
}, async (t) => {
  const browser = await chromium.launch({
    chromiumSandbox: disponibile?.recinto !== false,
    ...(disponibile?.canale === undefined ? {} : { channel: disponibile.canale }),
    ...(disponibile?.eseguibile === undefined ? {} : { executablePath: disponibile.eseguibile }),
  });
  t.after(() => browser.close());
  const pagina = await browser.newPage();
  const url = linkReddit("https://www.reddit.com/r/esempio/comments/abc123/prova/")!;
  const htmlThread = `<!doctype html><main>
    <shreddit-post comment-count="3"><h1>Restaurare una sedia</h1><p>Come tratto il legno?</p></shreddit-post>
    <shreddit-comment-tree>
      <shreddit-comment>Inizia con carta fine.</shreddit-comment>
      <button onclick="document.body.dataset.votato='si'">Vota</button>
      <form><button onclick="document.body.dataset.inviato='si'">Show more comments</button></form>
      <button onclick="this.outerHTML='<shreddit-comment>Una seconda risposta.</shreddit-comment>'">Show more replies</button>
      <a href="/r/esempio/comments/abc123/prova/risposta">More comments</a>
    </shreddit-comment-tree>
  </main>`;
  await pagina.route("**/*", (rotta) => rotta.fulfill({
    contentType: "text/html; charset=utf-8",
    body: rotta.request().url() === url.href ? htmlThread : "<main>Questa comunità è privata.</main>",
  }));
  await pagina.goto(url.href);
  const leggi = (commenti: boolean, espandi = false) =>
    pagina.evaluate(letturaDellaPaginaReddit(url, commenti, espandi)) as Promise<Record<string, unknown>>;
  const soloPost = await leggi(false);
  assert.equal(soloPost.titolo, "Restaurare una sedia");
  assert.equal(soloPost.commenti, undefined);
  await leggi(false, true);
  const prima = await leggi(true);
  assert.match(String(prima.commenti), /Inizia con carta fine/);
  assert.doesNotMatch(String(prima.commenti), /Una seconda risposta/);
  assert.equal(prima.espandibili, 1);
  assert.equal(prima.parziale, true);
  assert.deepEqual(await leggi(true, true), { pagina: "thread", espanso: true });
  const dopo = await leggi(true, true);
  assert.match(String(dopo.commenti), /Una seconda risposta/);
  assert.equal(dopo.espandibili, 0);
  assert.equal(dopo.parziale, true);
  assert.equal(await pagina.locator("body").getAttribute("data-votato"), null);
  assert.equal(await pagina.locator("body").getAttribute("data-inviato"), null);
  assert.equal(pagina.url(), url.href);
  await pagina.locator("shreddit-comment-tree form, shreddit-comment-tree a").evaluateAll((elementi) => elementi.forEach((elemento) => elemento.remove()));
  assert.equal((await leggi(true)).parziale, true, "Reddit segnala più commenti di quanti siano visibili");
  await pagina.locator("shreddit-post").evaluate((elemento) => elemento.setAttribute("comment-count", "2"));
  assert.equal((await leggi(true)).parziale, false);

  await pagina.goto(url.href + "?bloccato=1");
  assert.deepEqual(await leggi(true, true), {
    pagina: "contenuto del thread assente", titolo: undefined, post: "", commenti: "",
    avviso: "Questa comunità è privata.", espandibili: 0, parziale: true,
  });
  await pagina.goto("https://www.reddit.com/login/");
  assert.deepEqual(await leggi(true, true), { pagina: "login o verifica" });
  await pagina.goto("https://www.reddit.com/comments/altro/");
  assert.deepEqual(await leggi(true, true), { pagina: "indirizzo diverso dal thread" });
  await pagina.goto("https://example.org/comments/abc123/");
  assert.deepEqual(await leggi(true, true), { pagina: "fuori da Reddit" });
});
