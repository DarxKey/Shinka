/**
 * Prova a vista dell'estensione pronta «monitor-modelli-locali» (ADR 0079), in un browser vero, con
 * un ponte finto al posto di quello di Shinka: segue la conversazione, mostra stato, misure e
 * risorse, scrive le righe come testo inerte, e ricomincia da capo quando cambia la conversazione o
 * l'istanza del server. Con SHINKA_PROVA_IMMAGINI, in quella cartella resta l'immagine.
 */

import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { estensionePronta } from "../centro/riferimento-estensioni.ts";
import { MonitorDeiModelli } from "../centro/monitor-modelli.ts";
import { azioniDellaHome } from "../centro/strumenti-home.ts";
import { allestisci, PASSWORD } from "./banco.ts";
import { browserDiProva } from "./browser-di-prova.ts";

const disponibile = browserDiProva();
const cartellaWeb = join(import.meta.dirname, "..", "..", "web", "dist");

/** Il ponte finto: la conversazione si cambia con __qui, le risposte del monitor con __monitor. */
const PONTE = `
window.__chiamate = [];
window.__monitor = {};
window.__fai = [];
window.shinka = {
  alloStato(fai) { window.__fai.push(fai); fai(window.__stato); return () => {}; },
  async get(percorso) {
    window.__chiamate.push(percorso);
    if (percorso.startsWith("/api/modelli-locali/risorse/")) {
      return { sistema: { nuclei: 32 }, campione: { cpu: 41, memoria: { usata: 40 * 1024 ** 3, totale: 64 * 1024 ** 3 }, gpu: [{ nome: "RTX 4090", uso: 97, temperatura: 71, memoria: { usata: 22 * 1024 ** 3, totale: 24 * 1024 ** 3 } }] } };
    }
    const conversazione = new URL("http://x" + percorso).searchParams.get("conversazione");
    return window.__monitor[conversazione] ?? { voci: [], nota: "Questa conversazione non usa un modello locale: sceglilo nel menu del modello." };
  },
};
window.__stato = { qui: { tipo: "home" }, tema: "scuro", ambienti: [] };
window.__qui = (qui) => { window.__stato = { ...window.__stato, qui }; for (const fai of window.__fai) fai(window.__stato); };
`;

function voce(stato: string, righe: { n: number; testo: string }[], istanza = "i1"): Record<string, unknown> {
  return {
    ruolo: "conversazione",
    nome: "qwen",
    modello: "qwen4-35b-a3b",
    idAmbiente: "pc",
    nomeAmbiente: "PC Windows",
    porta: 8080,
    stato,
    istanza,
    misure: { contestoUsato: 24576, contestoMassimo: 98304, promptTokS: 2521.9, generazioneTokS: 66.5, richiesteInCorso: 1, fonti: ["slot", "righe"] },
    misureMancanti: "metriche spente: llama-server le dà con --metrics",
    processo: { pid: 36776, cpu: 312.5, memoria: 2 * 1024 ** 3 },
    console: { disponibile: true, righe, ultima: righe.at(-1)?.n ?? 0 },
  };
}

test("il monitor dei modelli locali segue la conversazione, mostra misure e risorse, e scrive le righe come testo", { skip: disponibile === undefined ? "su questa macchina non c'è un browser per la prova" : false, timeout: 60_000 }, async (t) => {
  const pronta = estensionePronta("monitor-modelli-locali");
  assert.ok(!("motivo" in pronta), JSON.stringify(pronta));
  assert.deepEqual(pronta.api, ["GET /api/modelli-locali/monitor", "GET /api/modelli-locali/risorse/*"]);
  assert.deepEqual(pronta.pagine[0]?.posti.map((uno) => uno.posto), ["barra-destra"]);
  const browser = await chromium.launch({
    chromiumSandbox: disponibile?.recinto !== false,
    ...(disponibile?.canale === undefined ? {} : { channel: disponibile.canale }),
    ...(disponibile?.eseguibile === undefined ? {} : { executablePath: disponibile.eseguibile }),
  });
  t.after(() => browser.close());
  const pagina = await browser.newPage({ viewport: { width: 360, height: 900 } });
  // Il ponte finto entra in cima alla pagina, come quello vero; il monitor della Home ha una voce.
  const MONITOR_HOME = { voci: [voce("generazione", [{ n: 1, testo: "main: server is listening" }, { n: 2, testo: "<img src=x onerror=alert(1)> error: prova" }])] };
  const html = pronta.pagine[0]!.html.replace("<head>", `<head><script>${PONTE}\nwindow.__monitor.home = ${JSON.stringify(MONITOR_HOME)};</script>`);
  await pagina.setContent(html);
  await pagina.getByText("scrive la risposta").waitFor();
  await pagina.getByText("Processore (nodo)").waitFor({ timeout: 10_000 });
  // Le righe sono testo: il tag non diventa un'immagine.
  assert.equal(await pagina.locator(".console img").count(), 0);
  assert.match(await pagina.locator(".console").innerText(), /<img src=x onerror=alert\(1\)> error: prova/);
  assert.match(await pagina.locator("body").innerText(), /66,5 tok\/s[\s\S]*VRAM[\s\S]*Processo del server \(pid 36776\): 312,5% di un nucleo · 2 GiB di RAM/);
  // Il giro dopo chiede solo le righe nuove.
  await pagina.waitForFunction(() => (window as unknown as { __chiamate: string[] }).__chiamate.some((uno) => uno.includes("letto=qwen%3Ai1%3A2")));
  const foto = process.env.SHINKA_PROVA_IMMAGINI;
  if (foto !== undefined) {
    mkdirSync(foto, { recursive: true });
    await pagina.screenshot({ path: join(foto, "monitor-modelli-locali.png"), fullPage: true });
  }

  // Un'altra conversazione: niente righe né misure di prima.
  await pagina.evaluate(() => (window as unknown as { __qui: (qui: unknown) => void }).__qui({ tipo: "progetto", id: "p2" }));
  await pagina.getByText("Questa conversazione non usa un modello locale").waitFor();
  assert.equal(await pagina.locator(".console").count(), 0);
  // Una pagina fuori da una conversazione non chiede nulla.
  await pagina.evaluate(() => (window as unknown as { __qui: (qui: unknown) => void }).__qui({ tipo: "ambiente", id: "pc", nome: "PC" }));
  await pagina.getByText("Apri la Home o un progetto").waitFor();
  const prima = await pagina.evaluate(() => (window as unknown as { __chiamate: string[] }).__chiamate.length);
  await pagina.waitForTimeout(1800);
  assert.equal(await pagina.evaluate(() => (window as unknown as { __chiamate: string[] }).__chiamate.length), prima);
});

test("la proposta del monitor passa per la scheda e il ponte autenticato segue la chat selezionata", {
  skip: disponibile === undefined || !existsSync(join(cartellaWeb, "index.html")) ? "Manca il browser o l'interfaccia costruita." : false,
  timeout: 90_000,
}, async (t) => {
  const letture: string[] = [];
  const banco = await allestisci(t, {
    cartellaWeb,
    monitorModelli: (ambienti) => new MonitorDeiModelli({
      ambienti,
      home: (numero) => ({ permessi: "chiedi", modello: numero === 1 ? "locale:qwen" : "locale:piccolo" }),
      progetto: () => undefined,
      estensioni: () => ["qwen", "piccolo"].map((nome) => ({
        id: nome, nome, descrizione: "", chiavi: [], aggiunta: "",
        definizione: { tipo: "modello-locale", modello: nome, comando: "llama-server", argomenti: [], variabili: {}, porta: 8080, contesto: 8192, uscita: 2048, impegni: ["medium"] },
        ambienti: [{ idAmbiente: "centro", accesa: true, strumenti: [], provata: "" }],
      })),
      locale: {
        lettura: async (nome) => {
          letture.push(nome);
          return {
            nome, modello: nome, stato: "pronto", porta: 8080, istanza: nome,
            misure: { fonti: [] },
            console: { disponibile: true, ultima: 1, righe: [{ n: 1, testo: "Console di " + nome }] },
          };
        },
      },
    }),
  });
  assert.equal((await banco.centro.inject("/api/modelli-locali/monitor")).statusCode, 401);
  assert.equal((await banco.centro.inject("/api/modelli-locali/risorse/centro")).statusCode, 401);
  await banco.centro.listen({ host: "127.0.0.1", port: 0 });
  const azioni = azioniDellaHome({ ambienti: banco.ambienti, lavori: banco.lavori, proposte: banco.proposte, home: () => banco.casa, agisci: banco.agisci, interfaccia: banco.interfaccia });
  const browser = await chromium.launch({
    chromiumSandbox: disponibile?.recinto !== false,
    ...(disponibile?.canale === undefined ? {} : { channel: disponibile.canale }),
    ...(disponibile?.eseguibile === undefined ? {} : { executablePath: disponibile.eseguibile }),
  });
  t.after(() => browser.close());
  const pagina = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await pagina.goto("http://127.0.0.1:" + (banco.centro.server.address() as AddressInfo).port);
  await pagina.fill("#password", PASSWORD);
  await pagina.click('button[type="submit"]');
  await pagina.locator("form.scrittura textarea").waitFor();
  const pronta = estensionePronta("monitor-modelli-locali");
  assert.ok(!("motivo" in pronta));
  assert.equal((await azioni.proponiInterfaccia(pronta)).isError, undefined);
  const scheda = pagina.getByRole("group", { name: "Estensione dell'interfaccia da confermare" });
  await scheda.getByRole("button", { name: "Conferma" }).click();
  const riquadro = pagina.frameLocator(".barra-destra iframe");
  await riquadro.getByText("Console di qwen", { exact: true }).waitFor();
  await riquadro.getByText("Processore (nodo)", { exact: true }).waitFor();
  const risorse = await pagina.request.get(new URL("/api/modelli-locali/risorse/centro", pagina.url()).href);
  assert.equal(risorse.status(), 200);
  const campione = await risorse.json();
  assert.deepEqual(Object.keys(campione), ["campione"]);
  assert.ok(Object.keys(campione.campione).every((chiave) => ["cpu", "memoria", "gpu"].includes(chiave)));
  const foto = process.env.SHINKA_PROVA_IMMAGINI;
  if (foto !== undefined) {
    mkdirSync(foto, { recursive: true });
    await pagina.screenshot({ path: join(foto, "monitor-nella-home.png") });
  }
  await pagina.getByRole("button", { name: "Nuova chat parallela" }).click();
  await riquadro.getByText("Console di piccolo", { exact: true }).waitFor();
  assert.equal(await riquadro.getByText("Console di qwen", { exact: true }).count(), 0);
  await pagina.getByRole("button", { name: "Chiudi la barra delle estensioni" }).click();
  await pagina.locator(".barra-destra iframe").waitFor({ state: "detached" });
  const prima = letture.length;
  await pagina.waitForTimeout(1700);
  assert.equal(letture.length, prima);
  await pagina.setViewportSize({ width: 390, height: 844 });
  await pagina.getByRole("button", { name: "Apri la barra delle estensioni" }).click();
  await riquadro.getByText("Console di piccolo", { exact: true }).waitFor();
  assert.equal(await pagina.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
  if (foto !== undefined) await pagina.screenshot({ path: join(foto, "monitor-nella-home-telefono.png") });
});
