/**
 * Prova a vista del browser del progetto (ADR 0085): l'interfaccia costruita, in un browser vero.
 * Sulla porta dell'anteprima è rimasto il service worker di una PWA aperta tempo fa, che risponde
 * al posto di ogni sito: aprendo l'applicazione di un altro progetto, quello se ne va da solo e la
 * pagina arriva dal sito vero. Poi la barra degli indirizzi apre un altro sito dell'ambiente.
 * Si salta dove manca il browser o l'interfaccia costruita. Con SHINKA_PROVA_IMMAGINI, in quella
 * cartella restano le immagini.
 */

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { createServer as createHttpServer, type Server } from "node:http";
import { createServer, type AddressInfo } from "node:net";
import { join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { allestisci, PASSWORD } from "./banco.ts";
import { browserDiProva } from "./browser-di-prova.ts";

const cartellaWeb = join(import.meta.dirname, "..", "..", "web", "dist");
const disponibile = browserDiProva();
const salta =
  disponibile === undefined
    ? "su questa macchina non c'è un browser per la prova"
    : !existsSync(join(cartellaWeb, "index.html"))
      ? "l'interfaccia non è costruita"
      : false;

async function portaLibera(): Promise<number> {
  const server = createServer();
  await new Promise<void>((fatto) => server.listen(0, "127.0.0.1", fatto));
  const { port } = server.address() as AddressInfo;
  await new Promise((fatto) => server.close(fatto));
  return port;
}

/** Un sito che risponde sempre con la stessa pagina, su una porta di questa macchina. */
async function sito(titolo: string, porta = 0): Promise<{ server: Server; porta: number }> {
  const server = createHttpServer((_domanda, risposta) => {
    risposta.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`<!doctype html><h1>${titolo}</h1>`);
  });
  await new Promise<void>((fatto) => server.listen(porta, "127.0.0.1", fatto));
  return { server, porta: (server.address() as AddressInfo).port };
}

const chiudi = (server: Server) => new Promise((fatto) => server.close(fatto));

test("il browser del progetto si libera del service worker di un'altra PWA e apre i siti scritti nella barra", { skip: salta, timeout: 120_000 }, async (t) => {
  const portaAnteprima = await portaLibera();
  const banco = await allestisci(t, { cartellaWeb, portaAnteprima });
  const progetto = await banco.lavori.crea("Ricettario", "centro", "Un'app per le ricette.");
  await banco.centro.listen({ host: "127.0.0.1", port: 0 });
  const indirizzo = `http://127.0.0.1:${(banco.centro.server.address() as AddressInfo).port}`;

  const browser = await chromium.launch({
    chromiumSandbox: disponibile?.recinto !== false,
    ...(disponibile?.canale === undefined ? {} : { channel: disponibile.canale }),
    ...(disponibile?.eseguibile === undefined ? {} : { executablePath: disponibile.eseguibile }),
  });
  t.after(() => browser.close());
  const contesto = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const cartellaImmagini = process.env.SHINKA_PROVA_IMMAGINI;
  if (cartellaImmagini !== undefined) await mkdir(cartellaImmagini, { recursive: true });

  // Tempo fa, sulla porta dell'anteprima, una PWA ha registrato il suo service worker: da allora
  // risponde lui a ogni pagina di quella origine, qualunque sito ci passi.
  const vecchia = createHttpServer((domanda, risposta) => {
    if (domanda.url === "/sw.js") {
      risposta.writeHead(200, { "content-type": "text/javascript" }).end(`
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (evento) => evento.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (evento) => {
  if (evento.request.mode === "navigate") evento.respondWith(new Response("<h1>Gioco dal service worker</h1>", { headers: { "content-type": "text/html" } }));
});`);
      return;
    }
    risposta.writeHead(200, { "content-type": "text/html" }).end("<h1>Gioco</h1><script>navigator.serviceWorker.register('/sw.js')</script>");
  });
  await new Promise<void>((fatto) => vecchia.listen(portaAnteprima, "127.0.0.1", fatto));
  const pwa = await contesto.newPage();
  await pwa.goto(`http://127.0.0.1:${portaAnteprima}/`);
  await pwa.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await pwa.reload();
  await pwa.getByText("Gioco dal service worker").waitFor();
  await pwa.close();
  await chiudi(vecchia);

  // Adesso sulla porta c'è il server dell'anteprima di Shinka.
  const { creaServerAnteprima } = await import("../centro/server-anteprima.ts");
  const serverAnteprima = await creaServerAnteprima({ accesso: banco.accesso, anteprime: banco.anteprime });
  await serverAnteprima.listen({ host: "127.0.0.1", port: portaAnteprima });
  t.after(() => serverAnteprima.close());
  const ricette = await sito("Le ricette di casa");
  const router = await sito("Il router di casa");
  t.after(() => Promise.all([chiudi(ricette.server), chiudi(router.server)]));

  const pagina = await contesto.newPage();
  const fotografa = async (nome: string) => {
    if (cartellaImmagini === undefined) return;
    await pagina.waitForTimeout(400);
    await pagina.screenshot({ path: join(cartellaImmagini, `browser-${nome}.png`) });
  };
  await pagina.goto(`${indirizzo}/`);
  await pagina.fill("#password", PASSWORD);
  await pagina.click('button[type="submit"]');
  await pagina.locator("form.scrittura textarea").waitFor();
  await pagina.goto(`${indirizzo}/#/progetti/${progetto.id}`);
  await pagina.getByRole("button", { name: "Browser del progetto" }).click();

  // La barra: una porta di localhost. La prima pagina può arrivare dal service worker rimasto,
  // ma quello se ne va e la pagina si ricarica dal sito vero.
  const barra = pagina.getByLabel(/Indirizzo da aprire da/);
  await barra.fill(String(ricette.porta));
  await pagina.locator(".anteprima-barra").getByRole("button", { name: "Vai" }).click();
  const riquadro = pagina.frameLocator(".anteprima-riquadro");
  await riquadro.getByText("Le ricette di casa").waitFor({ timeout: 20_000 });
  assert.equal(await barra.inputValue(), `localhost:${ricette.porta}`);
  const registrati = await pagina
    .frames()
    .find((frame) => frame.url().startsWith(`http://127.0.0.1:${portaAnteprima}`))
    ?.evaluate(() => navigator.serviceWorker.getRegistrations().then((elenco) => elenco.length));
  assert.equal(registrati, 0);
  await fotografa("applicazione");

  // Un altro sito che l'ambiente raggiunge, scritto con il suo indirizzo e un percorso.
  await barra.fill(`127.0.0.1:${router.porta}/stato`);
  await barra.press("Enter");
  await riquadro.getByText("Il router di casa").waitFor();
  assert.equal(banco.anteprime.stato().aperta?.origine, `http://127.0.0.1:${router.porta}`);
  assert.equal(banco.anteprime.stato().aperta?.percorso, "/stato");
  await fotografa("router");

  // Un indirizzo che non si può aprire lo dice, e il sito aperto resta.
  await barra.fill("ftp://nas.lan");
  await barra.press("Enter");
  await pagina.locator(".anteprima > .errore").getByText(/solo indirizzi http e https/).waitFor();
  await riquadro.getByText("Il router di casa").waitFor();

  // Sul telefono la barra sta nella sua riga.
  await pagina.setViewportSize({ width: 390, height: 844 });
  await fotografa("telefono");
});
