/**
 * Le estensioni che non partono si riprovano nella stessa chat (ADR 0087), con il Claude Code vero
 * contro un server finto che parla come l'API di Anthropic: al primo avvio il vault è chiuso e
 * l'estensione non parte; al messaggio dopo il processo riparte, l'estensione arriva al modello e
 * la conversazione prosegue con la sua storia.
 */

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { EventoConversazione } from "../protocollo/eventi.ts";
import { programmaDiClaude } from "./accessi.ts";
import { Conversazione } from "./conversazione.ts";
import type { FonteEstensioni, ServerDelleEstensioni } from "./estensioni.ts";
import type { ModelliLocali, PresaDelModello } from "./modelli-locali.ts";
import { apriConversazione } from "./motore.ts";

const CLAUDE = programmaDiClaude()[0] ?? "";
const salta = existsSync(CLAUDE) ? false : "il programma di Claude Code non c'è";

/** Il server finto: risponde «OK» e ricorda gli strumenti e la storia di ogni richiesta. */
async function gateway(): Promise<{ indirizzo: string; richieste: { strumenti: string[]; storia: string }[]; chiudi: () => void }> {
  const richieste: { strumenti: string[]; storia: string }[] = [];
  const server = createServer((domanda: IncomingMessage, risposta: ServerResponse) => {
    let corpo = "";
    domanda.on("data", (pezzo: Buffer) => (corpo += pezzo.toString()));
    domanda.on("end", () => {
      const dati = JSON.parse(corpo || "{}") as { messages?: unknown; model: string; tools?: { name?: string }[] };
      if (domanda.url?.startsWith("/v1/messages/count_tokens")) return risposta.end(JSON.stringify({ input_tokens: 20 }));
      if (!domanda.url?.startsWith("/v1/messages")) return risposta.end("{}");
      if ((dati.tools ?? []).length > 0) richieste.push({ strumenti: (dati.tools ?? []).map((uno) => uno.name ?? ""), storia: JSON.stringify(dati.messages ?? []) });
      const messaggio = { id: "msg_finto", role: "assistant", type: "message", model: dati.model, content: [], stop_reason: null, usage: { input_tokens: 20, output_tokens: 1 } };
      risposta.writeHead(200, { "Content-Type": "text/event-stream" });
      for (const evento of [
        { type: "message_start", message: messaggio },
        { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "OK" } },
        { type: "content_block_stop", index: 0 },
        { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 2 } },
        { type: "message_stop" },
      ]) {
        risposta.write(`event: ${evento.type}\ndata: ${JSON.stringify(evento)}\n\n`);
      }
      risposta.end();
    });
  });
  await new Promise<void>((fatto) => server.listen(0, "127.0.0.1", fatto));
  return { indirizzo: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, richieste, chiudi: () => server.close() };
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

test("un'estensione che non è partita si riprova al messaggio dopo, nella stessa chat (ADR 0087)", { skip: salta, timeout: 180_000 }, async (t) => {
  const finto = await gateway();
  t.after(() => finto.chiudi());
  const cartella = mkdtempSync(join(tmpdir(), "shinka-estensioni-riprovate-"));
  const prima = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = mkdtempSync(join(tmpdir(), "shinka-estensioni-riprovate-conf-"));
  t.after(() => {
    if (prima === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = prima;
  });

  // Un server MCP vero, su stdio, con uno strumento.
  const sonda = join(cartella, "sonda.mjs");
  writeFileSync(
    sonda,
    `import { createInterface } from "node:readline";
createInterface({ input: process.stdin }).on("line", (riga) => {
  const r = JSON.parse(riga); if (r.id === undefined) return;
  const risultato = r.method === "initialize" ? { protocolVersion: r.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "appunti", version: "1" } }
    : r.method === "tools/list" ? { tools: [{ name: "cerca", description: "Cerca negli appunti.", inputSchema: { type: "object", properties: {} } }] } : {};
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: r.id, result: risultato }) + "\\n");
});`,
  );
  // Il vault è chiuso al primo avvio, aperto dopo.
  let vaultAperto = false;
  const estensioni: FonteEstensioni = {
    plugin: () => [],
    server: async (): Promise<ServerDelleEstensioni> =>
      vaultAperto
        ? { server: { appunti: { type: "stdio", command: process.execPath, args: [sonda] } }, nonPartite: [] }
        : { server: {}, nonPartite: [{ nome: "appunti", motivo: "Il vault è chiuso: il proprietario deve sbloccarlo dalla pagina del vault con la sua frase." }] },
  };

  const eventi: EventoConversazione[] = [];
  const porta = apriConversazione(
    {
      cartella,
      istruzioni: "Rispondi in breve.",
      strumenti: "claude-code",
      strumentiSenzaRichiesta: [],
      impostazioni: { modello: "locale:finto", permessi: "senza-permessi" },
      modelliLocali: { prendi: () => presaVerso(finto.indirizzo), modelli: () => [] } as unknown as ModelliLocali,
      estensioni,
      alEvento: (evento) => eventi.push(evento),
      alIdSessione: () => {},
    },
    { predefinito: "claude", apri: (cfg) => new Conversazione(cfg) },
  );
  t.after(() => porta.chiudi());
  const conclusi = () => eventi.filter((evento) => evento.tipo === "turno-concluso").length;

  porta.invia("Primo messaggio.");
  await finche(() => conclusi() === 1, "il primo turno finisce");
  assert.ok(
    eventi.some((evento) => evento.tipo === "errore" && /"appunti" non è partita.*Il vault è chiuso.*Riprovo con il prossimo messaggio\./.test(evento.messaggio)),
    "lo dice nella chat",
  );
  assert.ok(!finto.richieste.at(-1)?.strumenti.includes("mcp__appunti__cerca"), "al primo turno lo strumento non c'è");

  // Il proprietario apre il vault e scrive di nuovo nella stessa chat.
  vaultAperto = true;
  porta.invia("Secondo messaggio.");
  await finche(() => conclusi() === 2, "il secondo turno finisce");
  assert.ok(eventi.some((evento) => evento.tipo === "nota" && evento.testo === 'L\'estensione "appunti" ora è attiva in questa conversazione.'));
  const ultima = finto.richieste.at(-1);
  assert.ok(ultima?.strumenti.includes("mcp__appunti__cerca"), `lo strumento arriva: ${ultima?.strumenti.join(", ")}`);
  // È la stessa conversazione: il modello ha ancora il primo messaggio.
  assert.ok(ultima?.storia.includes("Primo messaggio."));
  assert.equal(eventi.filter((evento) => evento.tipo === "errore").length, 1);
});
