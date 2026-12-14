import assert from "node:assert/strict";
import { existsSync } from "node:fs";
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

test("attività e scena con più chat indipendenti", { skip: salta, timeout: 120_000 }, async (t) => {
  const banco = await allestisci(t, { cartellaWeb });
  await banco.centro.listen({ host: "127.0.0.1", port: 0 });
  const progetto = await banco.lavori.crea("Videogioco", "centro", "Disegna la mappa");
  await finche(() => banco.conversazioniLocali.length === 1, "il progetto apre la sua conversazione");
  banco.conversazioniLocali[0]?.emetti({ tipo: "turno-concluso", riuscito: true, durataMs: 1 });
  const indirizzo = `http://localhost:${(banco.centro.server.address() as AddressInfo).port}`;
  const browser = await chromium.launch({
    chromiumSandbox: disponibile?.recinto !== false,
    ...(disponibile?.canale === undefined ? {} : { channel: disponibile.canale }),
    ...(disponibile?.eseguibile === undefined ? {} : { executablePath: disponibile.eseguibile }),
  });
  t.after(() => browser.close());
  const pagina = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await pagina.goto(`${indirizzo}/`);
  await pagina.fill("#password", PASSWORD);
  await pagina.click('button[type="submit"]');
  await pagina.locator("form.scrittura textarea").waitFor();
  const foto = async (nome: string) => {
    const cartella = process.env.SHINKA_PROVA_IMMAGINI;
    if (cartella) await pagina.screenshot({ path: join(cartella, "scene-" + nome + ".png"), animations: "disabled" });
  };
  pagina.setDefaultTimeout(10_000);
  const due = progetto.id + "~chat-2";
  await banco.lavori.apriChat(progetto.id);
  banco.lavori.invia(due, "Verifica i livelli");
  await finche(() => banco.conversazioniLocali.length === 2, "è partita la chat parallela");
  banco.conversazioniLocali[0]?.emetti({ tipo: "titolo-chat", titolo: "Mappa del villaggio" });
  banco.conversazioniLocali[1]?.emetti({ tipo: "titolo-chat", titolo: "Livelli di difficoltà" });
  await pagina.locator('a[href="#/attivita"]').click();
  await pagina.locator('[data-fase="lavoro"] .apri-chat', { hasText: "Livelli" }).waitFor();
  await pagina.locator('[data-fase="verifica"] .apri-chat', { hasText: "Mappa" }).waitFor();
  await pagina.getByRole("button", { name: "Alba", exact: true }).click();
  for (const titolo of ["Mappa", "Livelli"]) await pagina.getByRole("button", { name: "Aggiungi ai riquadri " + titolo }).click();
  assert.equal(await pagina.locator('[data-fase="lavoro"] .apri-chat strong').innerText(), "Videogioco");
  assert.equal(await pagina.locator('[data-fase="lavoro"] .argomento-chat').innerText(), "Livelli di difficoltà");
  await foto("attivita");
  await pagina.getByRole("button", { name: "Riquadri · 2" }).click();
  await pagina.getByLabel("Nome della scena").fill("Sviluppo");
  await pagina.getByRole("button", { name: "Salva scena" }).click();
  await pagina.locator("h1", { hasText: "Sviluppo" }).waitFor();
  const chat = pagina.locator(".riquadri .chat");
  await chat.first().locator('select[aria-label="Modello"]').selectOption("sonnet");
  await chat.nth(1).locator('select[aria-label="Modello"]').selectOption("haiku");
  await finche(() => banco.lavori.impostazioni(due).modello === "haiku" && banco.lavori.impostazioni(progetto.id).modello === "sonnet", "due scelte indipendenti");
  await pagina.reload();
  await chat.nth(1).locator(".fumetto").first().waitFor();
  assert.equal(await chat.count(), 2);
  assert.equal(await pagina.locator(".guscio").getAttribute("data-paesaggio"), "alba");
  assert.equal(await chat.first().locator('select[aria-label="Modello"]').inputValue(), "sonnet");
  assert.equal(await chat.nth(1).locator('select[aria-label="Modello"]').inputValue(), "haiku");
  await foto("affiancate");
  await chat.nth(1).getByRole("button", { name: "Apri Livelli" }).click();
  await pagina.locator('.scheda-chat[aria-current="true"]', { hasText: "Livelli" }).waitFor();
  await foto("chat");
  await pagina.locator(".menu-affianca").click();
  const dialogo = pagina.getByRole("dialog", { name: "Scegli i riquadri" });
  await dialogo.getByRole("button", { name: /Livelli/, pressed: true }).waitFor();
  await pagina.keyboard.press("Escape");
  await dialogo.waitFor({ state: "detached" });
  await pagina.locator(".menu-sessione > summary").click();
  const chi = pagina.locator(".scheda-sessione .chi-implementa");
  await chi.getByRole("button", { name: "Scegli chi implementa" }).click();
  await chi.getByLabel("Routing automatico per incarico").check();
  await chi.getByLabel("Modello di chi implementa semplice").selectOption("haiku");
  await chi.getByLabel("Modello di chi implementa ordinario").selectOption("sonnet");
  await chi.getByLabel("Modello di chi implementa complesso").selectOption("opus");
  await chi.getByRole("button", { name: "Salva" }).click();
  await chi.getByText("Routing automatico", { exact: true }).waitFor();
  assert.equal(banco.lavori.chiImplementa(progetto.id)?.routing?.complesso.modello, "opus");
  await pagina.goto(indirizzo + "/#/attivita");
  await pagina.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await pagina.setViewportSize({ width: 390, height: 844 });
  await pagina.locator(".bacheca").waitFor();
  assert.equal(await pagina.locator(".tavola").evaluate((el) => el.scrollWidth <= el.clientWidth), true);
  await foto("telefono");
  await pagina.getByRole("button", { name: "Riquadri · 2" }).click();
  await chat.nth(1).locator(".fumetto").first().waitFor();
  assert.equal(await pagina.locator(".riquadri").evaluate((el) => el.scrollWidth <= el.clientWidth), true);
  await foto("verticali");

  // Quattro flussi di chat più il quadro. Deve rimanere possibile scrivere anche in HTTP/1.1.
  await pagina.setViewportSize({ width: 1440, height: 1000 });
  await banco.casa.apriChat();
  banco.casa.canale.pubblica({ tipo: "titolo-chat", titolo: "Agenda" });
  banco.casa.chat(2)?.canale.pubblica({ tipo: "titolo-chat", titolo: "Ricerca" });
  await pagina.getByRole("button", { name: "Scegli chat" }).click();
  const selezione = pagina.getByRole("dialog", { name: "Scegli i riquadri" });
  await selezione.getByLabel("Filtra chat").fill("Home");
  for (const titolo of ["Agenda", "Ricerca"]) await selezione.getByRole("button", { name: new RegExp(titolo) }).click();
  await selezione.getByText("4 di 4").waitFor();
  await selezione.getByRole("button", { name: "Apri riquadri" }).click();
  const quarta = chat.nth(3);
  const campo = quarta.locator("textarea").last();
  await campo.fill("Prova dalla quarta chat");
  await campo.press("Enter");
  await finche(() => banco.conversazioniHome.at(-1)?.inviati.includes("Prova dalla quarta chat") === true, "la quarta chat riceve il messaggio");
  assert.equal(banco.conversazioniHome[0]?.inviati.length, 0);
  await foto("quattro");
  await pagina.getByLabel("Apri scena").selectOption("Sviluppo");
  await quarta.waitFor({ state: "detached" });
  assert.equal(await chat.count(), 2);
  for (const titolo of ["Livelli", "Mappa"]) await pagina.getByRole("button", { name: new RegExp("Togli dai riquadri " + titolo) }).click();
  await pagina.locator(".riquadri-vuoti").waitFor();
  await foto("vuoti");
  await pagina.getByRole("button", { name: "Scegli chat" }).click();
  await selezione.getByRole("button", { name: /Agenda/ }).click();
  await selezione.getByRole("button", { name: /Ricerca/ }).click();
  await selezione.getByRole("button", { name: "Apri riquadri" }).click();
  await chat.nth(1).waitFor();
  await pagina.getByLabel("Apri scena").selectOption("Sviluppo");
  await chat.nth(1).locator("h1", { hasText: "Videogioco" }).waitFor();
});
