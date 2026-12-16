/**
 * «Interrompi e manda» (ADR 0086) con il Claude Code vero contro un server finto che parla come
 * l'API di Anthropic: mentre Claude aspetta un comando di trenta secondi, il messaggio mandato con
 * `subito` ferma il comando e arriva al modello in un turno suo, senza aspettare la fine.
 */

import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { EventoConversazione } from "../protocollo/eventi.ts";
import { programmaDiClaude } from "./accessi.ts";
import { Conversazione } from "./conversazione.ts";
import type { ModelliLocali, PresaDelModello } from "./modelli-locali.ts";
import { apriConversazione } from "./motore.ts";

const CLAUDE = programmaDiClaude()[0] ?? "";
const salta = existsSync(CLAUDE) ? false : "il programma di Claude Code non c'è";

/** Il server finto: al primo messaggio chiede un comando lungo; al messaggio «ALT» risponde e basta. */
async function gateway(): Promise<{ indirizzo: string; storie: string[]; chiudi: () => void }> {
  const storie: string[] = [];
  const server = createServer((domanda: IncomingMessage, risposta: ServerResponse) => {
    let corpo = "";
    domanda.on("data", (pezzo: Buffer) => (corpo += pezzo.toString()));
    domanda.on("end", () => {
      const dati = JSON.parse(corpo || "{}") as { messages?: unknown; model: string; tools?: unknown[] };
      if (domanda.url?.startsWith("/v1/messages/count_tokens")) return risposta.end(JSON.stringify({ input_tokens: 20 }));
      if (!domanda.url?.startsWith("/v1/messages")) return risposta.end("{}");
      const storia = JSON.stringify(dati.messages ?? []);
      if ((dati.tools ?? []).length > 0) storie.push(storia);
      const blocco = storia.includes("ALT")
        ? { type: "text", text: "Ricevuto." }
        : storia.includes("tool_use_id") || (dati.tools ?? []).length === 0
          ? { type: "text", text: "Fatto." }
          : { type: "tool_use", id: "toolu_lungo", name: "Bash", input: { command: "node -e \"setTimeout(() => console.log('fin' + 'ito'), 30000)\"", description: "Un lavoro lungo" } };
      const fine = blocco.type === "tool_use" ? "tool_use" : "end_turn";
      const messaggio = { id: "msg_finto", role: "assistant", type: "message", model: dati.model, content: [], stop_reason: null, usage: { input_tokens: 20, output_tokens: 1 } };
      const inizio = blocco.type === "tool_use" ? { ...blocco, input: {} } : { type: "text", text: "" };
      const delta = blocco.type === "tool_use" ? { type: "input_json_delta", partial_json: JSON.stringify((blocco as { input: unknown }).input) } : { type: "text_delta", text: (blocco as { text: string }).text };
      risposta.writeHead(200, { "Content-Type": "text/event-stream" });
      for (const evento of [
        { type: "message_start", message: messaggio },
        { type: "content_block_start", index: 0, content_block: inizio },
        { type: "content_block_delta", index: 0, delta },
        { type: "content_block_stop", index: 0 },
        { type: "message_delta", delta: { stop_reason: fine, stop_sequence: null }, usage: { output_tokens: 2 } },
        { type: "message_stop" },
      ]) {
        risposta.write(`event: ${evento.type}\ndata: ${JSON.stringify(evento)}\n\n`);
      }
      risposta.end();
    });
  });
  await new Promise<void>((fatto) => server.listen(0, "127.0.0.1", fatto));
  return { indirizzo: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, storie, chiudi: () => server.close() };
}

function presaVerso(indirizzo: string): PresaDelModello {
  return { modello: "modello-finto", indirizzo, contesto: 131_072, uscita: 16_000, pronto: Promise.resolve(), vramPiccoMb: () => undefined, lascia: () => {} };
}

async function finche(condizione: () => boolean, cosa: string, ms = 60_000): Promise<void> {
  for (const fine = Date.now() + ms; !condizione(); ) {
    if (Date.now() > fine) throw new Error(`Non è successo: ${cosa}`);
    await new Promise((fatto) => setTimeout(fatto, 100));
  }
}

for (const quando of ["a comando partito", "mentre Claude Code parte"] as const) {
test(`«Interrompi e manda» ferma il lavoro in corso e il messaggio arriva subito in un turno suo, ${quando} (ADR 0086)`, { skip: salta, timeout: 120_000 }, async (t) => {
  const finto = await gateway();
  t.after(() => finto.chiudi());
  const cartella = mkdtempSync(join(tmpdir(), "shinka-interrompi-"));
  const prima = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = mkdtempSync(join(tmpdir(), "shinka-interrompi-conf-"));
  t.after(() => {
    if (prima === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = prima;
  });

  const eventi: EventoConversazione[] = [];
  const porta = apriConversazione(
    {
      cartella,
      istruzioni: "Rispondi in breve.",
      strumenti: "claude-code",
      strumentiSenzaRichiesta: [],
      impostazioni: { modello: "locale:finto", permessi: "senza-permessi" },
      modelliLocali: { prendi: () => presaVerso(finto.indirizzo), modelli: () => [] } as unknown as ModelliLocali,
      alEvento: (evento) => eventi.push(evento),
      alIdSessione: () => {},
    },
    { predefinito: "claude", apri: (cfg) => new Conversazione(cfg) },
  );
  t.after(() => porta.chiudi());

  porta.invia("Lavora.");
  if (quando === "a comando partito") {
    // Il modello ha chiesto il comando lungo, e il comando è partito.
    await finche(() => finto.storie.length >= 1, "il modello chiede il comando");
    await new Promise((fatto) => setTimeout(fatto, 2_000));
    assert.equal(eventi.filter((evento) => evento.tipo === "turno-concluso").length, 0);
  }

  const partito = Date.now();
  porta.invia("ALT", [], { subito: true });
  await finche(() => finto.storie.some((storia) => storia.includes("ALT")), "il messaggio arriva al modello", 25_000);
  const dopo = Date.now() - partito;
  await finche(() => eventi.filter((evento) => evento.tipo === "turno-concluso").length >= 2, "il turno nuovo finisce");

  // Non ha aspettato i trenta secondi del comando.
  assert.ok(dopo < 15_000, `il messaggio è arrivato dopo ${dopo} ms`);
  // Prima il turno interrotto, poi il messaggio, poi il suo turno: nessun messaggio dentro il turno fermato.
  const ordine = eventi.filter((evento) => ["turno-iniziato", "turno-concluso", "messaggio-proprietario"].includes(evento.tipo)).map((evento) => (evento.tipo === "messaggio-proprietario" ? `messaggio:${evento.testo}` : evento.tipo));
  assert.deepEqual(ordine, ["messaggio:Lavora.", "turno-iniziato", "turno-concluso", "messaggio:ALT", "turno-iniziato", "turno-concluso"]);
  // Il comando lungo non è arrivato in fondo.
  assert.ok(!finto.storie.some((storia) => storia.includes("finito")), "il comando è stato fermato");
});
}
