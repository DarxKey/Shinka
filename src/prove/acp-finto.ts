/**
 * Un Antigravity CLI finto in modo ACP, per le prove della conversazione con Gemini: risponde come
 * il programma vero alle richieste che Shinka usa, e all'accesso da terminale (`acp --login`).
 * Senza accesso dice che manca.
 * Con FINTO_REGISTRO scrive lì, una riga per volta, le richieste ricevute.
 *
 *   node src/prove/acp-finto.ts acp
 */

import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

/** L'accesso c'è con FINTO_ACCESSO=1, o se esiste il file FINTO_GEMINI_ACCESSO, che l'accesso da terminale scrive. */
const fileAccesso = process.env.FINTO_GEMINI_ACCESSO;
const conAccesso = process.env.FINTO_ACCESSO === "1" || (fileAccesso !== undefined && existsSync(fileAccesso));
const registro = process.env.FINTO_REGISTRO;
const sessioni = new Map<string, string[]>();
let numero = 0;
let attesaPermesso: ((risposta: Record<string, unknown>) => void) | undefined;
let cancellato = false;

const scrivi = (messaggio: Record<string, unknown>): void => {
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...messaggio })}\n`);
};
const aggiorna = (sessionId: string, update: Record<string, unknown>): void => scrivi({ method: "session/update", params: { sessionId, update } });

const OPZIONI = [
  { id: "model", category: "model", type: "select", currentValue: "gemini-uno", options: [{ value: "gemini-uno", name: "Gemini Uno" }, { value: "gemini-due", name: "Gemini Due" }] },
  { id: "thought_level", category: "thought_level", type: "select", currentValue: "high", options: ["low", "medium", "high", "xhigh"].map((value) => ({ value, name: value })) },
  { id: "mode", category: "mode", type: "select", currentValue: "default", options: [{ value: "default", name: "Default" }] },
];

async function prompt(id: unknown, sessionId: string, testo: string): Promise<void> {
  sessioni.get(sessionId)?.push(testo);
  cancellato = false;
  aggiorna(sessionId, { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Penso." } });
  if (testo === "simula quota") {
    for (const text of ["⚠ Individual quota reached. ", "Please upgrade your subscription to increase your limits. Resets in 23h12m55s."]) {
      aggiorna(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text } });
    }
    scrivi({ id, result: { stopReason: "end_turn" } });
    return;
  }
  if (testo.includes("comando")) {
    const chiamata = { toolCallId: "c1", name: "run_command", kind: "execute", title: "ls", rawInput: { CommandLine: "ls -la", toolSummary: "Elenca" } };
    aggiorna(sessionId, { sessionUpdate: "tool_call", ...chiamata, status: "pending" });
    const risposta = await new Promise<Record<string, unknown>>((risolvi) => {
      attesaPermesso = risolvi;
      scrivi({ id: `p${++numero}`, method: "session/request_permission", params: { sessionId, toolCall: chiamata, options: [{ optionId: "allow", kind: "allow_once" }, { optionId: "always", kind: "allow_always" }, { optionId: "deny", kind: "reject_once" }] } });
    });
    const scelta = (risposta.outcome as { optionId?: string } | undefined)?.optionId;
    const permesso = scelta === "allow" || scelta === "always";
    aggiorna(sessionId, { sessionUpdate: "tool_call_update", toolCallId: "c1", status: permesso ? "completed" : "failed", rawOutput: permesso ? { output: "ciao.txt" } : "negato" });
  }
  if (testo.includes("domanda")) {
    // Come ask_question di Antigravity: un modulo, una proprietà con le scelte e una per la risposta scritta.
    const risposta = await new Promise<Record<string, unknown>>((risolvi) => {
      attesaPermesso = risolvi;
      scrivi({
        id: `e${++numero}`,
        method: "elicitation/create",
        params: {
          sessionId,
          toolCallId: "q1",
          mode: "form",
          message: "The agent has a question.",
          requestedSchema: {
            type: "object",
            properties: {
              q1: { type: "string", title: "Che colore vuoi?", oneOf: [{ const: "1", title: "Rosso" }, { const: "2", title: "Blu" }] },
              q1_other: { type: "string", title: "Other" },
            },
          },
        },
      });
    });
    aggiorna(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `Risposta: ${JSON.stringify(risposta)}. ` } });
  }
  if (testo.includes("strumento")) {
    aggiorna(sessionId, { sessionUpdate: "tool_call", toolCallId: "m1", name: "mcp_shinka_ricorda", kind: "other", title: "Run", rawInput: { testo: "x", toolSummary: "Ricorda" }, status: "completed", content: [{ type: "content", content: { type: "text", text: "Annotato." } }] });
  }
  if (testo.includes("lento")) {
    await new Promise((fatto) => setTimeout(fatto, 2000));
    if (cancellato) {
      scrivi({ id, result: { stopReason: "cancelled" } });
      return;
    }
  }
  aggiorna(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Ciao, " } });
  aggiorna(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `ho ricevuto: ${testo.split("\n").at(-1)}` } });
  aggiorna(sessionId, { sessionUpdate: "usage_update", used: 1000, size: 100_000 });
  scrivi({ id, result: { stopReason: "end_turn", usage: { inputTokens: 10, outputTokens: 5 } } });
}

if (process.argv.includes("--login")) {
  // L'accesso da terminale: l'indirizzo della pagina di Google, poi il codice incollato.
  process.stdout.write("Open this link in a browser to log in with Google:\n\n  https://accounts.google.com/o/oauth2/auth?client_id=finto\n\nThen paste the authorization code, or the full URL of the page you land on, and press Enter:\n");
  createInterface({ input: process.stdin }).once("line", (codice) => {
    if (codice.trim() === "codice-buono") {
      if (fileAccesso !== undefined) writeFileSync(fileAccesso, "sì");
      process.exit(0);
    }
    process.stderr.write('couldn\'t log in: token exchange failed: oauth2: "invalid_grant"\n');
    process.exit(1);
  });
} else createInterface({ input: process.stdin }).on("line", (riga) => {
  const messaggio = JSON.parse(riga) as { id?: unknown; method?: string; params?: Record<string, unknown>; result?: Record<string, unknown> };
  if (registro !== undefined && messaggio.method !== undefined) appendFileSync(registro, `${JSON.stringify({ method: messaggio.method, params: messaggio.params })}\n`);
  if (messaggio.method === undefined) {
    if (messaggio.result !== undefined) attesaPermesso?.(messaggio.result);
    return;
  }
  const { id, method, params = {} } = messaggio;
  const sessionId = String(params.sessionId ?? "");
  switch (method) {
    case "initialize":
      scrivi({ id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {} }, _meta: { antigravity: { systemPrompt: { append: true } } } } } });
      return;
    case "session/cancel":
      cancellato = true;
      return;
  }
  if (!conAccesso) {
    scrivi({ id, error: { code: -32000, message: "Authentication required" } });
    return;
  }
  switch (method) {
    case "session/new": {
      const nuova = `sessione-${++numero}`;
      sessioni.set(nuova, []);
      scrivi({ id, result: { sessionId: nuova, configOptions: OPZIONI } });
      return;
    }
    case "session/resume":
      if (!sessioni.has(sessionId) && !sessionId.startsWith("sessione-")) {
        scrivi({ id, error: { code: -32602, message: "Session not found" } });
        return;
      }
      sessioni.set(sessionId, sessioni.get(sessionId) ?? []);
      scrivi({ id, result: { sessionId, configOptions: OPZIONI } });
      return;
    case "session/load":
      aggiorna(sessionId, { sessionUpdate: "user_message_chunk", content: { type: "text", text: "Ricordati la parola mela." } });
      aggiorna(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Ricordata." } });
      scrivi({ id, result: {} });
      return;
    case "session/list":
    case "session/close":
    case "session/set_config_option":
      scrivi({ id, result: {} });
      return;
    case "session/prompt": {
      const testo = ((params.prompt as { type?: string; text?: string }[]) ?? []).filter((parte) => parte.type === "text").map((parte) => parte.text).join("\n");
      void prompt(id, sessionId, testo);
      return;
    }
    default:
      scrivi({ id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
});
