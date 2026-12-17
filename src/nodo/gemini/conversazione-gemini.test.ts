import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import type { EventoConversazione } from "../../protocollo/eventi.ts";
import type { ModoPermessi } from "../../protocollo/impostazioni.ts";
import { apriConversazione } from "../motore.ts";
import { ConversazioneGemini, modoDiGemini } from "./conversazione-gemini.ts";

const FINTO = [process.execPath, join(import.meta.dirname, "..", "..", "prove", "acp-finto.ts")];

async function finche(condizione: () => boolean, che: string): Promise<void> {
  for (const fine = Date.now() + 10_000; Date.now() < fine; ) {
    if (condizione()) return;
    await new Promise((fatto) => setTimeout(fatto, 20));
  }
  throw new Error(`non è successo in tempo: ${che}`);
}

function apri(t: { after(fn: () => unknown): void }, opzioni: { permessi?: ModoPermessi; accesso?: boolean; idSessione?: string } = {}) {
  const cartella = mkdtempSync(join(tmpdir(), "shinka-gemini-"));
  const registro = join(cartella, "registro.jsonl");
  const eventi: EventoConversazione[] = [];
  const sessioni: string[] = [];
  const conversazione = new ConversazioneGemini(
    {
      cartella,
      istruzioni: "claude-code",
      istruzioniAggiunte: "Tieni aggiornato STATO.md.",
      strumenti: "claude-code",
      strumentiSenzaRichiesta: [],
      strumentiNostri: () => ({ shinka: createSdkMcpServer({ name: "shinka", version: "1.0.0", tools: [tool("ricorda", "Ricorda.", { testo: z.string() }, async () => ({ content: [{ type: "text", text: "Annotato." }] }))] }) }),
      impostazioni: { permessi: opzioni.permessi ?? "chiedi", modello: "gemini-due", impegno: "max" },
      ...(opzioni.idSessione === undefined ? {} : { idSessione: opzioni.idSessione }),
      alEvento: (evento) => eventi.push(evento),
      alIdSessione: (id) => sessioni.push(id),
    },
    { comando: FINTO, env: { ...process.env, FINTO_ACCESSO: opzioni.accesso === false ? "0" : "1", FINTO_REGISTRO: registro } },
  );
  t.after(async () => {
    conversazione.chiudi();
    await rm(cartella, { recursive: true, force: true });
  });
  const richieste = (): { method: string; params: Record<string, unknown> }[] =>
    readFileSync(registro, "utf8").trim().split("\n").filter((riga) => riga !== "").map((riga) => JSON.parse(riga) as { method: string; params: Record<string, unknown> });
  return { conversazione, eventi, sessioni, richieste };
}

const testi = (eventi: EventoConversazione[]): string[] => eventi.flatMap((evento) => (evento.tipo === "testo-concluso" ? [evento.testo] : []));
const conclusi = (eventi: EventoConversazione[]): number => eventi.filter((evento) => evento.tipo === "turno-concluso").length;

test("un messaggio diventa un turno di Gemini: ragionamento, testo a frammenti, contesto, token e modelli; le scelte vanno alla sessione", async (t) => {
  const { conversazione, eventi, sessioni, richieste } = apri(t);
  conversazione.invia("Ciao");
  await finche(() => conclusi(eventi) === 1, "il turno finisce");
  assert.equal(eventi[0]?.tipo, "messaggio-proprietario");
  assert.equal(eventi[1]?.tipo, "turno-iniziato");
  assert.deepEqual(eventi.find((evento) => evento.tipo === "ragionamento"), { tipo: "ragionamento", idRagionamento: "r1", testo: "Penso." });
  assert.deepEqual(testi(eventi), ["Ciao, ho ricevuto: Ciao"]);
  assert.partialDeepStrictEqual(eventi.find((evento) => evento.tipo === "turno-concluso"), { riuscito: true, token: { ingresso: 10, uscita: 5 } });
  assert.partialDeepStrictEqual(
    eventi.find((evento) => evento.tipo === "stato" && evento.stato.modelli !== undefined),
    { stato: { motore: "gemini", modelli: [{ valore: "gemini-uno", nome: "Gemini Uno", impegni: ["low", "medium", "high", "xhigh"] }, { valore: "gemini-due" }] } },
  );
  assert.partialDeepStrictEqual(eventi.find((evento) => evento.tipo === "stato" && evento.stato.contesto !== undefined), { stato: { contesto: { usati: 1000, massimo: 100_000, percento: 1 } } });
  assert.deepEqual(sessioni, ["sessione-1"]);
  const fatte = richieste();
  // Le istruzioni di Shinka e il ponte degli strumenti arrivano con la sessione.
  const nuova = fatte.find((voce) => voce.method === "session/new")?.params as { mcpServers: { name: string }[]; _meta: { antigravity: { systemPrompt: { append: string } } } };
  assert.match(nuova._meta.antigravity.systemPrompt.append, /Tieni aggiornato STATO\.md\.[\s\S]*Comandi in sfondo[\s\S]*Nomi degli strumenti in questo motore/);
  assert.deepEqual(nuova.mcpServers.map((server) => server.name), ["shinka", "sfondo"]);
  // Modello, impegno («max» diventa il più alto di Gemini) e modo, prima del messaggio.
  assert.deepEqual(
    fatte.filter((voce) => voce.method === "session/set_config_option").map((voce) => [voce.params.configId, voce.params.value]),
    [["model", "gemini-due"], ["thought_level", "xhigh"], ["mode", "default"]],
  );
  // Al secondo messaggio non si rimandano.
  conversazione.invia("Ancora");
  await finche(() => conclusi(eventi) === 2, "il secondo turno finisce");
  assert.equal(richieste().filter((voce) => voce.method === "session/set_config_option").length, 3);
});

test("un comando chiede il permesso al proprietario; senza permessi passa da sé; il no arriva a Gemini", async (t) => {
  const { conversazione, eventi } = apri(t);
  conversazione.invia("Lancia un comando");
  await finche(() => eventi.some((evento) => evento.tipo === "permesso-richiesto"), "il permesso è chiesto");
  assert.partialDeepStrictEqual(eventi.find((evento) => evento.tipo === "permesso-richiesto"), { idPermesso: "c1", strumento: "Bash", ingresso: { command: "ls -la" } });
  assert.equal(conversazione.decidiPermesso("c1", "negato"), true);
  await finche(() => conclusi(eventi) === 1, "il turno finisce");
  assert.partialDeepStrictEqual(eventi.find((evento) => evento.tipo === "azione-conclusa"), { idAzione: "c1", errore: true, esito: "negato" });

  const libero = apri(t, { permessi: "senza-permessi" });
  libero.conversazione.invia("Lancia un comando, poi uno strumento");
  await finche(() => conclusi(libero.eventi) === 1, "il turno senza permessi finisce");
  assert.equal(libero.eventi.some((evento) => evento.tipo === "permesso-richiesto"), false);
  assert.partialDeepStrictEqual(libero.eventi.find((evento) => evento.tipo === "azione-conclusa"), { idAzione: "c1", errore: false, esito: "ciao.txt" });
  // Uno strumento di Shinka si riconosce dal suo spazio, senza il riassunto che Antigravity aggiunge.
  assert.partialDeepStrictEqual(libero.eventi.find((evento) => evento.tipo === "azione-iniziata" && evento.idAzione === "m1"), { strumento: "mcp__shinka__ricorda", ingresso: { testo: "x" } });
});

test("una sessione si riprende; una che non c'è più ricomincia e lo dice; la storia si rilegge", async (t) => {
  const ripresa = apri(t, { idSessione: "sessione-7" });
  ripresa.conversazione.invia("Ciao");
  await finche(() => conclusi(ripresa.eventi) === 1, "il turno finisce");
  assert.deepEqual(ripresa.sessioni, []);
  assert.ok(ripresa.richieste().some((voce) => voce.method === "session/resume" && voce.params.sessionId === "sessione-7"));
  assert.deepEqual(await ripresa.conversazione.storia(), [
    { chi: "proprietario", testo: "Ricordati la parola mela." },
    { chi: "motore", testo: "Ricordata." },
  ]);

  const persa = apri(t, { idSessione: "sparita" });
  persa.conversazione.invia("Ciao");
  await finche(() => conclusi(persa.eventi) === 1, "il turno finisce");
  assert.deepEqual(persa.sessioni, ["", "sessione-1"]);
  assert.ok(persa.eventi.some((evento) => evento.tipo === "errore" && /non si può riprendere/.test(evento.messaggio)));
});

test("senza accesso il turno finisce e dice dove collegare Gemini; interrompere ferma il turno", async (t) => {
  const senza = apri(t, { accesso: false });
  senza.conversazione.invia("Ciao");
  await finche(() => conclusi(senza.eventi) === 1, "il turno finisce");
  assert.partialDeepStrictEqual(senza.eventi.find((evento) => evento.tipo === "turno-concluso"), { riuscito: false, errore: "Gemini non ha un accesso in questo ambiente: collegalo dalla pagina Impostazioni, alla voce Accessi." });

  const { conversazione, eventi } = apri(t);
  conversazione.invia("Un lavoro lento");
  await finche(() => eventi.some((evento) => evento.tipo === "ragionamento") || eventi.some((evento) => evento.tipo === "turno-iniziato"), "il turno comincia");
  await new Promise((fatto) => setTimeout(fatto, 500));
  await conversazione.interrompi();
  await finche(() => conclusi(eventi) === 1, "il turno si ferma");
  assert.partialDeepStrictEqual(eventi.find((evento) => evento.tipo === "turno-concluso"), { riuscito: true, interrotto: true });
});

test("i modi dei permessi di Shinka diventano i modi di Antigravity", () => {
  assert.deepEqual((["chiedi", "modifiche-libere", "automatico", "senza-permessi"] as const).map(modoDiGemini), ["default", "accept-edits", "auto", "auto"]);
});

test("le domande di Gemini compaiono nella scheda di Shinka, e la risposta torna come valore della scelta; anche scritta in chat", async (t) => {
  const { conversazione, eventi } = apri(t);
  conversazione.invia("Fammi una domanda");
  await finche(() => eventi.some((evento) => evento.tipo === "domande-poste"), "la scheda delle domande compare");
  assert.deepEqual(eventi.find((evento) => evento.tipo === "domande-poste"), {
    tipo: "domande-poste",
    idDomande: "q1",
    domande: [{ domanda: "Che colore vuoi?", intestazione: "Che colore vuoi?", opzioni: [{ etichetta: "Rosso" }, { etichetta: "Blu" }], piuScelte: false }],
  });
  // L'azione dello strumento delle domande non si mostra: c'è la scheda.
  assert.equal(conversazione.rispondiDomande("q1", { tipo: "risposte", risposte: ["Blu"] }), true);
  await finche(() => conclusi(eventi) === 1, "il turno finisce");
  assert.match(testi(eventi).at(-1) ?? "", /Risposta: \{"action":"accept","content":\{"q1":"2"\}\}/);

  conversazione.invia("Un'altra domanda");
  await finche(() => eventi.filter((evento) => evento.tipo === "domande-poste").length === 2, "la seconda scheda compare");
  conversazione.invia("Verde, grazie");
  await finche(() => conclusi(eventi) === 2, "il secondo turno finisce");
  assert.match(testi(eventi).at(-1) ?? "", /"content":\{"q1_other":"Verde, grazie"\}/);
});

test("l'avviso finale di quota di Gemini fa fallire il turno, una citazione no", async (t) => {
  const { conversazione, eventi } = apri(t);
  conversazione.invia("simula quota");
  await finche(() => conclusi(eventi) === 1, "arriva l'avviso");
  const esito = eventi.find((e) => e.tipo === "turno-concluso");
  assert.equal(esito?.riuscito, false);
  assert.match(esito?.errore ?? "", /quota individuale.*23h12m55s/);
  conversazione.invia("Spiega " + testi(eventi)[0]);
  await finche(() => conclusi(eventi) === 2, "seconda risposta");
  assert.equal(eventi.filter((e) => e.tipo === "turno-concluso").at(-1)?.riuscito, true);
});

for (const attesa of [0, 500]) {
  test(`«Interrompi e manda» vale anche con Gemini: il lavoro lento si ferma e il messaggio parte in un turno suo, anche dopo ${attesa} ms (ADR 0086)`, async (t) => {
    const cartella = mkdtempSync(join(tmpdir(), "shinka-gemini-"));
    const eventi: EventoConversazione[] = [];
    const porta = apriConversazione(
      {
        cartella,
        istruzioni: "claude-code",
        strumenti: "claude-code",
        strumentiSenzaRichiesta: [],
        impostazioni: { permessi: "chiedi", motore: "gemini", modello: "gemini-due" },
        alEvento: (evento) => eventi.push(evento),
        alIdSessione: () => {},
      },
      {
        predefinito: "gemini",
        apri: (cfg) => new ConversazioneGemini(cfg, { comando: FINTO, env: { ...process.env, FINTO_ACCESSO: "1", FINTO_REGISTRO: join(cartella, "registro.jsonl") } }),
      },
    );
    t.after(async () => {
      porta.chiudi();
      await rm(cartella, { recursive: true, force: true });
    });
    porta.invia("Un lavoro lento");
    await finche(() => eventi.some((evento) => evento.tipo === "turno-iniziato"), "il turno comincia");
    // Con 0 l'interruzione arriva mentre la sessione di Gemini si sta ancora aprendo.
    await new Promise((fatto) => setTimeout(fatto, attesa));
    porta.invia("Ciao", [], { subito: true });
    await finche(() => conclusi(eventi) === 2, "il turno nuovo finisce");
    const ordine = eventi.filter((evento) => ["turno-iniziato", "turno-concluso", "messaggio-proprietario"].includes(evento.tipo)).map((evento) => (evento.tipo === "messaggio-proprietario" ? `messaggio:${evento.testo}` : evento.tipo));
    assert.deepEqual(ordine, ["messaggio:Un lavoro lento", "turno-iniziato", "turno-concluso", "messaggio:Ciao", "turno-iniziato", "turno-concluso"]);
    assert.partialDeepStrictEqual(eventi.find((evento) => evento.tipo === "turno-concluso"), { interrotto: true });
  });
}

test("un'estensione che non è partita si riprova al messaggio dopo, nella stessa chat, anche con Gemini (ADR 0087)", async (t) => {
  const cartella = mkdtempSync(join(tmpdir(), "shinka-gemini-"));
  const eventi: EventoConversazione[] = [];
  let vaultAperto = false;
  const porta = apriConversazione(
    {
      cartella,
      istruzioni: "claude-code",
      strumenti: "claude-code",
      strumentiSenzaRichiesta: [],
      impostazioni: { permessi: "chiedi", motore: "gemini", modello: "gemini-due" },
      estensioni: {
        plugin: () => [],
        server: async () => (vaultAperto ? { server: {}, nonPartite: [] } : { server: {}, nonPartite: [{ nome: "appunti", motivo: "Il vault è chiuso." }] }),
      },
      alEvento: (evento) => eventi.push(evento),
      alIdSessione: () => {},
    },
    { predefinito: "gemini", apri: (cfg) => new ConversazioneGemini(cfg, { comando: FINTO, env: { ...process.env, FINTO_ACCESSO: "1", FINTO_REGISTRO: join(cartella, "registro.jsonl") } }) },
  );
  t.after(async () => {
    porta.chiudi();
    await rm(cartella, { recursive: true, force: true });
  });
  const finiti = () => eventi.filter((evento) => evento.tipo === "turno-concluso").length;
  porta.invia("Ciao");
  await finche(() => finiti() === 1, "il primo turno finisce");
  assert.ok(eventi.some((evento) => evento.tipo === "errore" && evento.messaggio.includes('"appunti" non è partita') && evento.messaggio.endsWith("Riprovo con il prossimo messaggio.")));
  vaultAperto = true;
  porta.invia("Ciao");
  await finche(() => finiti() === 2, "il secondo turno finisce");
  assert.ok(eventi.some((evento) => evento.tipo === "nota" && evento.testo === 'L\'estensione "appunti" ora è attiva in questa conversazione.'));
  assert.equal(eventi.filter((evento) => evento.tipo === "errore").length, 1);
});
