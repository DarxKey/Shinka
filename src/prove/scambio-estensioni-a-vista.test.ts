/**
 * Prova a vista dello scambio di estensioni (ADR 0071), in un browser vero: nella pagina Estensioni
 * si scelgono quelle da esportare e si scarica il file; caricato, nella Home compaiono le schede.
 * Con SHINKA_PROVA_IMMAGINI, in quella cartella resta l'immagine.
 */

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright-core";
import type { FileDiEstensioni } from "../protocollo/scambio-estensioni.ts";
import { allestisci, PASSWORD } from "./banco.ts";
import { browserDiProva } from "./browser-di-prova.ts";

const cartellaWeb = join(import.meta.dirname, "..", "..", "web", "dist");
const disponibile = browserDiProva();
const salta = disponibile === undefined ? "su questa macchina non c'è un browser per la prova" : !existsSync(join(cartellaWeb, "index.html")) ? "l'interfaccia non è costruita" : false;

test("nella pagina Estensioni si scarica il file delle estensioni scelte, e caricarlo propone le schede", { skip: salta, timeout: 120_000 }, async (t) => {
  const banco = await allestisci(t, { cartellaWeb, estensioni: {} });
  const proposta = await banco.estensioni!.proponi({ nome: "meteo", descrizione: "Dice che tempo fa.", idAmbiente: "centro", definizione: { tipo: "mcp-locale", comando: "node", argomenti: ["meteo.js"], variabili: {} }, chiavi: [] });
  assert.ok("idProposta" in proposta);
  await banco.estensioni!.conferma(proposta.idProposta);
  const id = banco.interfaccia.proponi({ nome: "orologio", descrizione: "Un orologio.", pagine: [], pulsanti: [], api: [], comandi: [], parti: [], tema: ":root { --accento: red; }" }, banco.canale);
  await banco.interfaccia.conferma(id);
  await banco.centro.listen({ host: "127.0.0.1", port: 0 });
  const indirizzo = `http://127.0.0.1:${(banco.centro.server.address() as AddressInfo).port}`;
  const browser = await chromium.launch({
    chromiumSandbox: disponibile?.recinto !== false,
    ...(disponibile?.canale === undefined ? {} : { channel: disponibile.canale }),
    ...(disponibile?.eseguibile === undefined ? {} : { executablePath: disponibile.eseguibile }),
  });
  t.after(() => browser.close());
  const pagina = await browser.newPage({ viewport: { width: 1200, height: 900 }, acceptDownloads: true });
  await pagina.goto(`${indirizzo}/`);
  await pagina.fill("#password", PASSWORD);
  await pagina.click('button[type="submit"]');
  await pagina.locator("form.scrittura textarea").waitFor();
  await pagina.goto(`${indirizzo}/#/estensioni`);
  // Ogni estensione dice che cosa arriva a ciascun motore (ADR 0078): aperta la scheda, una colonna per motore.
  await pagina.getByText("accesa in Unraid").first().click();
  const tabella = pagina.locator(".tabella-motori table").first();
  await tabella.waitFor();
  assert.deepEqual(await tabella.locator("thead th").allInnerTexts(), ["Ambiente", "Claude", "Codex", "Gemini", "Modelli locali"]);
  assert.deepEqual(await tabella.locator("tbody tr").first().locator("td").allInnerTexts(), ["sì", "sì", "sì", "sì"]);
  const sezione = pagina.getByRole("region", { name: "Portale in un'altra Shinka" });
  await sezione.getByRole("heading", { name: "Portale in un'altra Shinka" }).click();
  await sezione.getByLabel(/meteo/).waitFor();
  // Si toglie il tema: nel file resta solo meteo.
  await sezione.getByLabel(/orologio/).uncheck();
  const [scaricato] = await Promise.all([pagina.waitForEvent("download"), sezione.getByRole("button", { name: "Scarica il file" }).click()]);
  assert.match(scaricato.suggestedFilename(), /^shinka-estensioni-\d{4}-\d{2}-\d{2}\.json$/);
  const percorso = join(banco.cartella, "esportato.json");
  await scaricato.saveAs(percorso);
  const file = JSON.parse(readFileSync(percorso, "utf8")) as FileDiEstensioni;
  assert.deepEqual([file.motori.map((u) => u.nome), file.interfaccia.map((u) => u.nome)], [["meteo"], []]);
  await sezione.getByRole("status").filter({ hasText: "Scaricato il file con un'estensione" }).waitFor();
  const foto = process.env.SHINKA_PROVA_IMMAGINI;
  if (foto !== undefined) {
    mkdirSync(foto, { recursive: true });
    await sezione.screenshot({ path: join(foto, "scambio-estensioni.png") });
    await pagina.screenshot({ path: join(foto, "estensioni.png"), fullPage: true });
  }

  // Ricaricato: meteo è già nell'elenco con la stessa definizione, e la pagina lo dice; un file sbagliato pure.
  await sezione.locator('input[type="file"]').setInputFiles(percorso);
  await sezione.getByRole("status").filter({ hasText: /«meteo» non è stata proposta: .*già nell'elenco con questa stessa definizione/ }).waitFor();
  await sezione.locator('input[type="file"]').setInputFiles({ name: "altro.json", mimeType: "application/json", buffer: Buffer.from('{"nulla":1}') });
  await sezione.getByRole("alert").filter({ hasText: "Non è un file di estensioni di Shinka." }).waitFor();
});
