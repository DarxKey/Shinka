/**
 * Gli strumenti MCP con un modello locale (ADR 0084), con il Claude Code vero contro un server finto
 * che parla come l'API di Anthropic: Tool Search è spento, ogni strumento MCP arriva con il suo schema
 * intero, e nessun blocco `tool_reference` raggiunge il server, nemmeno riprendendo una sessione che
 * ne aveva (llama.cpp li rifiuta con un errore 500).
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { ambientePerModelloLocale } from "../harness/autenticazione.ts";
import type { EventoConversazione } from "../protocollo/eventi.ts";
import { programmaDiClaude } from "./accessi.ts";
import { Conversazione } from "./conversazione.ts";
import type { ModelliLocali, PresaDelModello } from "./modelli-locali.ts";

const CLAUDE = programmaDiClaude()[0] ?? "";
const salta = existsSync(CLAUDE) ? false : "il programma di Claude Code non c'è";

interface Richiesta {
  tools?: { name?: string; input_schema?: unknown; defer_loading?: boolean }[];
  messages?: unknown;
  stream?: boolean;
  model: string;
}

/** Un server finto all'API di Anthropic: con Tool Search chiede ToolSearch, poi chiude con «OK». */
async function gateway(): Promise<{ indirizzo: string; richieste: Richiesta[]; chiudi: () => void }> {
  const richieste: Richiesta[] = [];
  const server = createServer((domanda: IncomingMessage, risposta: ServerResponse) => {
    let corpo = "";
    domanda.on("data", (pezzo: Buffer) => (corpo += pezzo.toString()));
    domanda.on("end", () => {
      const dati = JSON.parse(corpo || "{}") as Richiesta;
      if (domanda.url?.startsWith("/v1/messages/count_tokens")) return risposta.end(JSON.stringify({ input_tokens: 20 }));
      if (!domanda.url?.startsWith("/v1/messages")) return risposta.end("{}");
      richieste.push(dati);
      const storia = JSON.stringify(dati.messages ?? []);
      const conRicerca = (dati.tools ?? []).some((uno) => uno.name === "ToolSearch") && !storia.includes("tool_use_id");
      const blocco = conRicerca ? { type: "tool_use", id: "toolu_cerca", name: "ToolSearch", input: { query: "select:mcp__sonda__cerca", max_results: 1 } } : { type: "text", text: "OK" };
      const fine = blocco.type === "tool_use" ? "tool_use" : "end_turn";
      const messaggio = { id: "msg_finto", role: "assistant", type: "message", model: dati.model, content: [], stop_reason: null, usage: { input_tokens: 20, output_tokens: 1 } };
      if (dati.stream !== true) return risposta.end(JSON.stringify({ ...messaggio, content: [blocco], stop_reason: fine }));
      const inizio = blocco.type === "tool_use" ? { ...blocco, input: {} } : { type: "text", text: "" };
      const delta = blocco.type === "tool_use" ? { type: "input_json_delta", partial_json: JSON.stringify((blocco as { input: unknown }).input) } : { type: "text_delta", text: "OK" };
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
  return { indirizzo: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, richieste, chiudi: () => server.close() };
}

/** Uno strumento di Shinka con uno schema da riconoscere. */
const strumentiNostri = () => ({
  shinka: createSdkMcpServer({ name: "shinka", version: "1.0.0", tools: [tool("ricorda", "Annota una preferenza.", { testo: z.string().describe("La voce da annotare") }, async () => ({ content: [{ type: "text", text: "ok" }] }))] }),
});

function presaVerso(indirizzo: string): PresaDelModello {
  return { modello: "inkling-2-mini", indirizzo, contesto: 131_072, uscita: 16_000, pronto: Promise.resolve(), vramPiccoMb: () => undefined, lascia: () => {} };
}

async function finche(condizione: () => boolean, cosa: string, ms = 60_000): Promise<void> {
  for (const fine = Date.now() + ms; !condizione(); ) {
    if (Date.now() > fine) throw new Error(`Non è successo: ${cosa}`);
    await new Promise((fatto) => setTimeout(fatto, 100));
  }
}

test("l'ambiente di un modello locale spegne Tool Search, salvo per un server che lo regge; quello cloud resta com'è", () => {
  const server = { indirizzo: "http://127.0.0.1:8080", modello: "inkling-2-mini", contesto: 131_072, uscita: 16_000 };
  assert.equal(ambientePerModelloLocale(server, { ENABLE_TOOL_SEARCH: "true" }).ENABLE_TOOL_SEARCH, "false");
  assert.equal(ambientePerModelloLocale({ ...server, ricercaStrumenti: true }, {}).ENABLE_TOOL_SEARCH, "true");
});

test("con un modello locale ogni strumento MCP arriva intero, e nessun tool_reference raggiunge il server, anche riprendendo una sessione che ne aveva (ADR 0084)", { skip: salta, timeout: 180_000 }, async (t) => {
  const finto = await gateway();
  t.after(() => finto.chiudi());
  const cartella = mkdtempSync(join(tmpdir(), "shinka-tool-search-"));
  const configurazione = mkdtempSync(join(tmpdir(), "shinka-tool-search-conf-"));
  const prima = { ...process.env };
  t.after(() => {
    for (const nome of ["CLAUDE_CONFIG_DIR", "ENABLE_TOOL_SEARCH"]) {
      if (prima[nome] === undefined) delete process.env[nome];
      else process.env[nome] = prima[nome];
    }
  });
  process.env.CLAUDE_CONFIG_DIR = configurazione;
  // Anche se l'ambiente lo chiedesse acceso, per il modello locale resta spento.
  process.env.ENABLE_TOOL_SEARCH = "true";

  // Una sessione nata con Tool Search acceso, come quelle di prima della correzione: ha un tool_reference.
  const sonda = join(cartella, "sonda.mjs");
  writeFileSync(
    sonda,
    `import { createInterface } from "node:readline";
createInterface({ input: process.stdin }).on("line", (riga) => {
  const r = JSON.parse(riga); if (r.id === undefined) return;
  const risultato = r.method === "initialize" ? { protocolVersion: r.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "sonda", version: "1" } }
    : r.method === "tools/list" ? { tools: [{ name: "cerca", description: "Cerca un valore.", inputSchema: { type: "object", properties: {} } }] } : {};
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: r.id, result: risultato }) + "\\n");
});`,
  );
  const mcp = join(cartella, "mcp.json");
  writeFileSync(mcp, JSON.stringify({ mcpServers: { sonda: { command: process.execPath, args: [sonda] } } }));
  // Il server finto sta in questo processo: Claude Code va avviato senza bloccarlo.
  const vecchia = await new Promise<{ status: number | null; stdout: string; stderr: string }>((fatto) => {
    const figlio = spawn(
      CLAUDE,
      ["--print", "--output-format", "json", "--model", "inkling-2-mini", "--setting-sources", "", "--strict-mcp-config", "--mcp-config", mcp, "--dangerously-skip-permissions", "Cerca il valore."],
      { cwd: cartella, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ANTHROPIC_BASE_URL: finto.indirizzo, ANTHROPIC_AUTH_TOKEN: "x", ENABLE_TOOL_SEARCH: "true", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" } },
    );
    let stdout = "";
    let stderr = "";
    figlio.stdout.on("data", (pezzo: Buffer) => (stdout += pezzo.toString()));
    figlio.stderr.on("data", (pezzo: Buffer) => (stderr += pezzo.toString()));
    const scadenza = setTimeout(() => figlio.kill(), 60_000);
    figlio.on("close", (status) => {
      clearTimeout(scadenza);
      fatto({ status, stdout, stderr });
    });
  });
  assert.equal(vecchia.status, 0, vecchia.stderr);
  const idSessione = (JSON.parse(vecchia.stdout) as { session_id: string }).session_id;
  assert.ok(finto.richieste.some((richiesta) => JSON.stringify(richiesta.messages).includes("tool_reference")), "la sessione di prima ha un tool_reference");
  const giaViste = finto.richieste.length;

  // La conversazione di Shinka la riprende con il modello locale.
  const eventi: EventoConversazione[] = [];
  const conversazione = new Conversazione({
    cartella,
    istruzioni: "Rispondi in breve.",
    strumenti: "claude-code",
    strumentiSenzaRichiesta: [],
    strumentiNostri,
    impostazioni: { modello: "locale:inkling", permessi: "senza-permessi" },
    idSessione,
    modelliLocali: { prendi: () => presaVerso(finto.indirizzo), modelli: () => [] } as unknown as ModelliLocali,
    alEvento: (evento) => eventi.push(evento),
    alIdSessione: () => {},
  });
  t.after(() => conversazione.chiudi());
  conversazione.invia("E adesso?");
  await finche(() => eventi.some((evento) => evento.tipo === "turno-concluso"), "il turno finisce");
  assert.partialDeepStrictEqual(eventi.find((evento) => evento.tipo === "turno-concluso"), { riuscito: true });

  const nuove = finto.richieste.slice(giaViste);
  assert.ok(nuove.length > 0);
  for (const richiesta of nuove) {
    const nomi = (richiesta.tools ?? []).map((uno) => uno.name);
    assert.ok(!nomi.includes("ToolSearch"), "niente ToolSearch");
    assert.ok(!(richiesta.tools ?? []).some((uno) => uno.defer_loading === true), "niente strumenti differiti");
    assert.ok(!JSON.stringify(richiesta.messages).includes('"tool_reference"'), "niente tool_reference");
    // Lo strumento di Shinka c'è, con lo schema intero.
    const ricorda = (richiesta.tools ?? []).find((uno) => uno.name === "mcp__shinka__ricorda");
    assert.ok(ricorda !== undefined, `lo strumento di Shinka c'è: ${nomi.join(", ")}`);
    assert.match(JSON.stringify(ricorda.input_schema), /"testo".*"La voce da annotare"/);
  }
  // La cronologia ripresa resta: il risultato di ToolSearch diventa un testo.
  assert.ok(JSON.stringify(nuove[0]?.messages).includes("Cerca il valore."));
});
