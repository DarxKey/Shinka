/**
 * Prova a vista dell'estensione pronta «monitor-modelli-locali» (ADR 0079), in un browser vero, con
 * un ponte finto al posto di quello di Shinka: segue la conversazione, mostra stato, misure e
 * risorse, scrive le righe come testo inerte, e ricomincia da capo quando cambia la conversazione o
 * l'istanza del server. Con SHINKA_PROVA_IMMAGINI, in quella cartella resta l'immagine.
 */

import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { estensionePronta } from "../centro/riferimento-estensioni.ts";
import { browserDiProva } from "./browser-di-prova.ts";

const disponibile = browserDiProva();

/** Il ponte finto: la conversazione si cambia con __qui, le risposte del monitor con __monitor. */
const PONTE = `
window.__chiamate = [];
window.__monitor = {};
window.__fai = [];
window.shinka = {
  alloStato(fai) { window.__fai.push(fai); fai(window.__stato); return () => {}; },
  async get(percorso) {
    window.__chiamate.push(percorso);
    if (percorso.startsWith("/api/ambienti/")) {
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
  assert.deepEqual(pronta.api, ["GET /api/modelli-locali/monitor", "GET /api/ambienti/*/risorse"]);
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
  assert.match(await pagina.locator("body").innerText(), /66,5 tok\/s[\s\S]*VRAM[\s\S]*Processo del server \(pid 36776\): 312,5% di un nucleo · 2\.0 GB di RAM/);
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
