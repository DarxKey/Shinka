/**
 * Prova a vista di «Interrompi e manda» (ADR 0086): l'interfaccia costruita, in un browser vero,
 * davanti a un centro con conversazioni finte. Il pulsante compare solo mentre il motore lavora e
 * c'è qualcosa da mandare; Invio mette il messaggio nel turno, il pulsante lo manda con `subito`,
 * nella Home e in un progetto, anche sul telefono. Si salta dove manca il browser o l'interfaccia
 * costruita. Con SHINKA_PROVA_IMMAGINI, in quella cartella restano le immagini.
 */

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { allestisci, finche, PASSWORD } from "./banco.ts";
import { browserDiProva } from "./browser-di-prova.ts";

const cartellaWeb = join(import.meta.dirname, "..", "..", "web", "dist");
const disponibile = browserDiProva();
const salta =
  disponibile === undefined
    ? "su questa macchina non c'è un browser per la prova"
    : !existsSync(join(cartellaWeb, "index.html"))
      ? "l'interfaccia non è costruita"
      : false;

test("«Interrompi e manda» compare solo mentre il motore lavora e c'è un messaggio, e lo manda subito", { skip: salta, timeout: 90_000 }, async (t) => {
  const banco = await allestisci(t, { cartellaWeb });
  const progetto = await banco.lavori.crea("Archivio", "centro", "Gestisce un archivio.");
  await finche(() => banco.conversazioniLocali.length === 1, "la conversazione del progetto parte");
  await banco.centro.listen({ host: "127.0.0.1", port: 0 });
  const indirizzo = `http://127.0.0.1:${(banco.centro.server.address() as AddressInfo).port}`;
  const browser = await chromium.launch({
    chromiumSandbox: disponibile?.recinto !== false,
    ...(disponibile?.canale === undefined ? {} : { channel: disponibile.canale }),
    ...(disponibile?.eseguibile === undefined ? {} : { executablePath: disponibile.eseguibile }),
  });
  t.after(() => browser.close());
  const pagina = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  const foto = process.env.SHINKA_PROVA_IMMAGINI;
  if (foto !== undefined) await mkdir(foto, { recursive: true });
  await pagina.goto(indirizzo);
  await pagina.fill("#password", PASSWORD);
  await pagina.click('button[type="submit"]');

  for (const [dove, conversazione] of [
    ["home", banco.home],
    ["progetto", banco.conversazioniLocali[0]!],
  ] as const) {
    if (dove === "progetto") {
      await pagina.setViewportSize({ width: 390, height: 844 });
      await pagina.goto(`${indirizzo}/#/progetti/${progetto.id}`);
    }
    const campo = pagina.locator("form.scrittura textarea");
    const striscia = pagina.locator(".interrompi-e-manda");
    await campo.waitFor();

    // A riposo, con un messaggio scritto, il pulsante non c'è. Il progetto appena nato lavora alle
    // istruzioni di Shinka: quel turno finisce prima.
    conversazione.emetti({ tipo: "turno-concluso", riuscito: true, durataMs: 1 });
    await pagina.getByRole("button", { name: "Interrompi", exact: true }).waitFor({ state: "detached" });
    await campo.fill("Una domanda");
    await pagina.waitForTimeout(200);
    assert.equal(await striscia.count(), 0);

    // Al lavoro e con il campo vuoto, nemmeno.
    await campo.fill("");
    conversazione.emetti({ tipo: "turno-iniziato" });
    await pagina.getByRole("button", { name: "Interrompi", exact: true }).waitFor();
    assert.equal(await striscia.count(), 0);

    // Al lavoro e con un messaggio: c'è. Invio lo mette nel turno, senza `subito`.
    await campo.fill(`Nel turno, ${dove}`);
    await striscia.waitFor();
    if (foto !== undefined) await pagina.screenshot({ path: join(foto, `interrompi-e-manda-${dove}.png`) });
    await campo.press("Enter");
    await finche(() => conversazione.inviati.includes(`Nel turno, ${dove}`), "il messaggio arriva");
    assert.equal(conversazione.inviatiSubito.includes(`Nel turno, ${dove}`), false);
    // Partito il messaggio, il campo si svuota e la striscia se ne va.
    await pagina.waitForFunction(() => document.querySelector<HTMLTextAreaElement>("form.scrittura textarea")?.value === "");
    await striscia.waitFor({ state: "detached" });

    // Il pulsante lo manda con `subito`, e il campo si svuota.
    await campo.fill(`Fermati, ${dove}`);
    await striscia.getByRole("button", { name: "Interrompi e manda" }).click();
    await finche(() => conversazione.inviatiSubito.includes(`Fermati, ${dove}`), "il messaggio arriva subito");
    await pagina.waitForFunction(() => document.querySelector<HTMLTextAreaElement>("form.scrittura textarea")?.value === "");
    await striscia.waitFor({ state: "detached" });
    conversazione.emetti({ tipo: "turno-concluso", riuscito: true, durataMs: 1 });
  }
});
