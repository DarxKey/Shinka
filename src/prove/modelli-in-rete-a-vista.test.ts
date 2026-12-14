/**
 * Prova a vista dei modelli locali in rete (ADR 0053), in un browser vero: nelle Impostazioni, tra i
 * modelli locali (ADR 0072), sotto un modello acceso su un nodo, la casella «In rete» con l'indirizzo del nodo già scritto, e la
 * regola del firewall per Windows. Si salta dove manca il browser o l'interfaccia costruita.
 */

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { allestisci, avviaNodoAccettato, finche, ID_NODO, PASSWORD } from "./banco.ts";
import { browserDiProva } from "./browser-di-prova.ts";

const cartellaWeb = join(import.meta.dirname, "..", "..", "web", "dist");
const disponibile = browserDiProva();
const salta =
  disponibile === undefined
    ? "su questa macchina non c'è un browser per la prova"
    : !existsSync(join(cartellaWeb, "index.html"))
      ? "l'interfaccia non è costruita"
      : false;

test("un modello locale acceso su un nodo si mette in rete dalle Impostazioni, e nella pagina Estensioni non c'è", { skip: salta, timeout: 120_000 }, async (t) => {
  const banco = await allestisci(t, { cartellaWeb, estensioni: {} });
  const estensioni = banco.estensioni;
  assert.ok(estensioni !== undefined);
  await banco.centro.listen({ host: "127.0.0.1", port: 0 });
  await avviaNodoAccettato(t, banco);
  await finche(() => banco.ambienti.stato().ambienti.find((uno) => uno.id === ID_NODO)?.indirizzoDelNodo !== undefined, "il centro sa da dove arriva il nodo");

  const libera = createServer();
  await new Promise<void>((fatto) => libera.listen(0, "127.0.0.1", fatto));
  const porta = (libera.address() as AddressInfo).port;
  await new Promise<void>((fatto) => libera.close(() => fatto()));
  const programma = join(banco.cartella, "server-del-modello.cjs");
  await writeFile(programma, "require('node:http').createServer((q, r) => r.end('ok')).listen(Number(process.argv[3]), '127.0.0.1')");
  const proposta = await estensioni.proponi({
    nome: "qwen",
    descrizione: "Qwen sulla scheda video.",
    idAmbiente: ID_NODO,
    definizione: { tipo: "modello-locale", comando: process.execPath, argomenti: [programma, "--port", String(porta)], variabili: {}, porta, modello: "qwen-prova", contesto: 65_536, uscita: 16_000, impegni: ["medium"] },
    chiavi: [],
  });
  assert.ok("idProposta" in proposta);
  assert.equal((await estensioni.conferma(proposta.idProposta))?.stato, "accesa");

  const indirizzo = `http://localhost:${(banco.centro.server.address() as AddressInfo).port}`;
  const browser = await chromium.launch({
    chromiumSandbox: disponibile?.recinto !== false,
    ...(disponibile?.canale === undefined ? {} : { channel: disponibile.canale }),
    ...(disponibile?.eseguibile === undefined ? {} : { executablePath: disponibile.eseguibile }),
  });
  t.after(() => browser.close());
  const contesto = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  const pagina = await contesto.newPage();
  await pagina.goto(`${indirizzo}/`);
  await pagina.fill("#password", PASSWORD);
  await pagina.click('button[type="submit"]');
  await pagina.locator("form.scrittura textarea").waitFor();
  // Tra le estensioni non compare più: è un modello.
  await pagina.goto(`${indirizzo}/#/estensioni`);
  await pagina.getByText("Ancora nessuna.").first().waitFor();
  assert.equal(await pagina.getByText("qwen").count(), 0);
  await pagina.goto(`${indirizzo}/#/impostazioni`);
  const sezione = pagina.getByRole("region", { name: "Modelli locali" });
  // Le schede sono chiuse: da chiusa dice dove è acceso, aperta mostra il resto.
  await sezione.getByText("acceso in PC Windows").click();

  const casella = pagina.getByLabel("In rete: lo usano anche la Home e i progetti delle altre macchine");
  await casella.waitFor();
  const campo = pagina.getByLabel("Indirizzo di «PC Windows» visto dal centro");
  // L'indirizzo è già quello da cui il nodo si è collegato.
  assert.equal(await campo.inputValue(), banco.ambienti.stato().ambienti.find((uno) => uno.id === ID_NODO)?.indirizzoDelNodo);
  await casella.click();
  await finche(() => estensioni.modelliInRete().length === 1, "il modello va in rete");
  await pagina.getByText(/vuole una chiave, che Shinka tiene per sé/).waitFor();
  assert.equal(await campo.isDisabled(), true);
  // La chiave non arriva mai alla pagina.
  const chiave = estensioni.modelliInRete()[0]?.chiave ?? "";
  assert.ok(chiave.length >= 16);
  assert.equal((await pagina.content()).includes(chiave), false);
  if (process.env.SHINKA_PROVA_IMMAGINI !== undefined) await pagina.screenshot({ path: join(process.env.SHINKA_PROVA_IMMAGINI, "modello-in-rete.png"), fullPage: true });

  // Il progetto non ha estensioni. Sia la guida sia il routing offrono il modello condiviso.
  const progetto = await banco.lavori.crea("Routing", "centro", "Prova", undefined, undefined, undefined, { estensioni: [] });
  const chat = await contesto.newPage();
  chat.setDefaultTimeout(10_000);
  await chat.goto(`${indirizzo}/#/progetti/${progetto.id}`);
  await chat.getByRole("heading", { name: "Routing" }).waitFor();
  await finche(() => banco.conversazioniLocali.length === 1, "parte la guida");
  const guida = banco.conversazioniLocali[0]!;
  const locali = guida.configurazione?.modelliLocali?.modelli();
  assert.ok(locali?.length);
  guida.emetti({
    tipo: "stato",
    stato: {
      modelli: [
        { motore: "claude", valore: "opus", nome: "Opus", descrizione: "" },
        ...locali,
        { motore: "codex", valore: "gpt", nome: "GPT", descrizione: "" },
      ],
    },
  });
  const voce = chat.locator('select[aria-label="Modello"] option[value="claude:locale:qwen"]');
  await voce.waitFor({ state: "attached" });
  assert.match(await voce.innerText(), /qwen-prova.*PC Windows/);
  await chat.locator(".menu-sessione > summary").click();
  const chi = chat.locator(".scheda-sessione .chi-implementa");
  await chi.getByRole("button", { name: "Scegli chi implementa" }).click();
  await chi.getByLabel("Routing automatico per incarico").check();
  await chi.getByLabel("Modello di chi implementa semplice").selectOption("claude:locale:qwen");
  if (process.env.SHINKA_PROVA_IMMAGINI !== undefined) await chat.screenshot({ path: join(process.env.SHINKA_PROVA_IMMAGINI, "routing-locale.png") });
  await chi.getByRole("button", { name: "Salva" }).click();
  await chi.getByText("Routing automatico", { exact: true }).waitFor();
  assert.equal(banco.lavori.chiImplementa(progetto.id)?.routing?.semplice.modello, "locale:qwen");
  await chat.close();

  await casella.click();
  await finche(() => estensioni.modelliInRete().length === 0, "il modello esce dalla rete");

  // Dal modulo se ne aggiunge un altro, senza scheda: l'ambiente lo prova e compare nell'elenco.
  const altra = createServer();
  await new Promise<void>((fatto) => altra.listen(0, "127.0.0.1", fatto));
  const portaNuova = (altra.address() as AddressInfo).port;
  await new Promise<void>((fatto) => altra.close(() => fatto()));
  await sezione.getByText("Aggiungi un modello locale").click();
  await sezione.getByLabel("Nome in Shinka").fill("gemma");
  await sezione.getByLabel("Ambiente in cui gira").selectOption({ label: "PC Windows" });
  await sezione.getByLabel("Programma del server, con il percorso completo").fill(process.execPath);
  await sezione.getByLabel("Argomenti, uno per riga").fill(`${programma}\n--port\n${portaNuova}`);
  await sezione.getByLabel("Porta su cui ascolta").fill(String(portaNuova));
  await sezione.getByLabel(/Nome del modello per il server/).fill("gemma-prova");
  await sezione.getByLabel(/Contesto del server/).fill("32768");
  await sezione.getByRole("button", { name: "Prova e aggiungi" }).click();
  await sezione.getByRole("status").filter({ hasText: "«gemma» è partito ed è nell'elenco." }).waitFor();
  await sezione.getByText("acceso in PC Windows").nth(1).waitFor();
  assert.deepEqual(estensioni.stato().estensioni.map((una) => una.nome), ["gemma", "qwen"]);
  if (process.env.SHINKA_PROVA_IMMAGINI !== undefined) await pagina.screenshot({ path: join(process.env.SHINKA_PROVA_IMMAGINI, "modelli-locali.png"), fullPage: true });
});
