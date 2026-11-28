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

test("in Home e nei progetti le descrizioni dei comandi si leggono aprendo il gruppo", { skip: salta, timeout: 60_000 }, async (t) => {
  const banco = await allestisci(t, { cartellaWeb });
  const progetto = await banco.lavori.crea("Archivio", "centro", "Gestisce un archivio.");
  await finche(() => banco.conversazioniLocali.length === 1, "la conversazione del progetto parte");
  const comando = `printf '%s\\n' '${"a".repeat(150)}'\nwc -l elenco.txt`;
  const uscita = `${"a".repeat(150)}\n4 elenco.txt`;
  for (const [conversazione, remoto] of [
    [banco.home, "mcp__shinka__esegui_in_ambiente"],
    [banco.conversazioniLocali[0]!, "mcp__shinka__esegui_nella_collegata"],
  ] as const) {
    conversazione.emetti({ tipo: "turno-iniziato" });
    conversazione.emetti({ tipo: "azione-iniziata", idAzione: "a1", strumento: "Bash", ingresso: { command: comando, description: "Conta le righe", timeout: 3000 } });
    conversazione.emetti({ tipo: "azione-conclusa", idAzione: "a1", esito: uscita, errore: false });
    conversazione.emetti({ tipo: "azione-iniziata", idAzione: "a2", strumento: remoto, ingresso: { comando: "Get-Location", descrizione: "Controlla la cartella", ambiente: "PC", secondi: 10 } });
    conversazione.emetti({ tipo: "azione-conclusa", idAzione: "a2", esito: "Cartella assente", errore: true });
    conversazione.emetti({ tipo: "azione-iniziata", idAzione: "a3", strumento: "PowerShell", ingresso: { command: "Get-Date", description: "   " } });
    conversazione.emetti({ tipo: "azione-conclusa", idAzione: "a3", esito: "Sabato", errore: false });
    conversazione.emetti({ tipo: "testo-concluso", idTesto: "t1", testo: "Ho finito i controlli." });
    conversazione.emetti({ tipo: "azione-iniziata", idAzione: "a4", strumento: "Bash", ingresso: { command: "pwd" } });
    conversazione.emetti({ tipo: "azione-conclusa", idAzione: "a4", esito: "/tmp/prova", errore: false });
    conversazione.emetti({ tipo: "turno-concluso", riuscito: true, durataMs: 1 });
  }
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

  for (const dove of ["home", "progetto"]) {
    if (dove === "progetto") {
      await pagina.setViewportSize({ width: 390, height: 844 });
      await pagina.goto(`${indirizzo}/#/progetti/${progetto.id}`);
    }
    const gruppo = pagina.locator(".riga.gruppo > details");
    const riepilogo = gruppo.locator(":scope > summary");
    const titolo = dove === "home" ? "3 azioni: Comando ×3" : "3 azioni: Comando ×2, Comando nella cartella collegata";
    const etichetta = riepilogo.getByText(titolo, { exact: true });
    await etichetta.waitFor();
    assert.ok(await etichetta.evaluate((elemento) => elemento.scrollWidth <= elemento.clientWidth));
    assert.equal(await riepilogo.locator(".stato").textContent(), "1 non riuscita");
    assert.doesNotMatch(await riepilogo.textContent() ?? "", /Conta le righe|Controlla la cartella/);
    assert.equal(await gruppo.getAttribute("open"), null);
    assert.equal(await gruppo.locator(".riga.azione").count(), 0);
    const senzaDescrizione = pagina.locator(".riga.azione summary").filter({ hasText: "pwd" });
    await senzaDescrizione.locator("code").getByText("pwd", { exact: true }).waitFor();
    if (foto !== undefined) await pagina.screenshot({ path: join(foto, `schede-comandi-${dove}-chiuse.png`), animations: "disabled" });

    await riepilogo.click();
    const prima = gruppo.locator(".riga.azione").nth(0);
    const seconda = gruppo.locator(".riga.azione").nth(1);
    const terza = gruppo.locator(".riga.azione").nth(2);
    await prima.locator("summary").getByText("Conta le righe", { exact: true }).waitFor();
    assert.equal(await prima.locator("summary code").count(), 0);
    assert.equal(await prima.locator("summary .stato").textContent(), "fatta");
    await seconda.locator("summary").getByText("Controlla la cartella", { exact: true }).waitFor();
    assert.equal(await seconda.locator("summary .stato").textContent(), "non riuscita");
    await terza.locator("summary code").getByText("Get-Date", { exact: true }).waitFor();

    await prima.locator("summary").click();
    await prima.getByText(/wc -l elenco\.txt/).waitFor();
    assert.equal(await prima.locator(".testo-del-comando").textContent(), comando);
    assert.match(await prima.locator(".corpo").textContent() ?? "", /"timeout": 3000/);
    assert.equal(await prima.locator(".corpo pre").last().textContent(), uscita);
    if (foto !== undefined) await pagina.screenshot({ path: join(foto, `schede-comandi-${dove}-aperte.png`), animations: "disabled" });

    await seconda.locator("summary").click();
    await seconda.locator(".testo-del-comando").getByText("Get-Location", { exact: true }).waitFor();
    assert.match(await seconda.locator(".corpo").textContent() ?? "", /"ambiente": "PC"/);
    assert.equal(await seconda.locator(".corpo pre").last().textContent(), "Cartella assente");

    await riepilogo.click();
    await prima.waitFor({ state: "detached" });
    assert.equal(await riepilogo.locator(".etichetta").textContent(), titolo);
    assert.equal(await gruppo.getAttribute("open"), null);
  }
});
