/**
 * La raccolta degli strumenti MCP di una conversazione, per i motori che li ricevono da Shinka come
 * processi (ADR 0076): Shinka si collega lei, come client, a ogni server (i suoi, quelli dei comandi
 * in sfondo e quelli delle estensioni, locali o remoti) e li offre di nuovo, uno spazio per server.
 *
 * Serve perché un motore può non accettare tutto ciò che un server offre: Antigravity CLI, per
 * esempio, toglie in silenzio gli strumenti con descrizione e schema troppo lunghi. Qui gli
 * strumenti che superano la misura non si dichiarano: si raggiungono con i due strumenti dello
 * spazio `estesi`, che ne dicono lo schema e li chiamano, e l'indice per le istruzioni li elenca.
 * Nulla qui dentro sa quale motore c'è.
 */

import type { McpServerConfig } from "@anthropic-ai/claude-agent-sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult, type Tool } from "@modelcontextprotocol/sdk/types.js";

/** Lo spazio dei due strumenti che raggiungono quelli troppo lunghi. */
export const SPAZIO_ESTESI = "estesi";
export const STRUMENTO_DESCRIVI = "descrivi_strumento";
export const STRUMENTO_USA = "usa_strumento";

/**
 * Quanto può essere lungo uno strumento dichiarato direttamente: descrizione più schema in JSON.
 * Antigravity CLI li toglie oltre i 2700 caratteri circa (provato il 8 dicembre 2026): si sta sotto.
 */
export const MISURA_DIRETTA = 2500;

/** Quanto può durare una chiamata a uno strumento: alcuni aspettano il proprietario. */
const DURATA_CHIAMATA_MS = 24 * 60 * 60 * 1000;

export function misura(strumento: Pick<Tool, "description" | "inputSchema">): number {
  return (strumento.description ?? "").length + JSON.stringify(strumento.inputSchema ?? {}).length;
}

/** Qualcosa che si collega a un trasporto MCP: un server, per il ponte che lo offre al motore. */
export interface Collegabile {
  connect(trasporto: Transport): Promise<void>;
}

interface Raccolto {
  client: Client;
  diretti: Tool[];
  estesi: Tool[];
}

function trasportoPer(configurazione: McpServerConfig, cwd: string): Transport {
  if (configurazione.type === "http") return new StreamableHTTPClientTransport(new URL(configurazione.url), { requestInit: { headers: configurazione.headers ?? {} } });
  if (configurazione.type === "sse") return new SSEClientTransport(new URL(configurazione.url), { requestInit: { headers: configurazione.headers ?? {} } });
  if (configurazione.type === "sdk") throw new Error("un server interno si collega in memoria");
  const ambiente: Record<string, string> = {};
  for (const [nome, valore] of Object.entries({ ...process.env, ...configurazione.env })) if (valore !== undefined) ambiente[nome] = valore;
  return new StdioClientTransport({ command: configurazione.command, args: configurazione.args ?? [], env: ambiente, cwd, stderr: "ignore" });
}

/** La prima frase di una descrizione, per l'indice. */
function inBreve(descrizione: string | undefined): string {
  const testo = (descrizione ?? "").replace(/\s+/g, " ").trim();
  const frase = /^.*?[.!?](?=\s|$)/.exec(testo)?.[0] ?? testo;
  return frase.length > 160 ? `${frase.slice(0, 159)}…` : frase;
}

export class RaccoltaStrumenti {
  readonly #raccolti = new Map<string, Raccolto>();

  private constructor() {}

  /**
   * Si collega a ogni server e ne legge gli strumenti. Un server che non parte resta fuori, e
   * `alNonPartito` lo dice.
   */
  static async apri(
    server: Record<string, McpServerConfig>,
    opzioni: { cwd: string; limite?: number; alNonPartito?: (nome: string, motivo: string) => void },
  ): Promise<RaccoltaStrumenti> {
    const raccolta = new RaccoltaStrumenti();
    const limite = opzioni.limite ?? MISURA_DIRETTA;
    const raccolti = new Map<string, Raccolto>();
    await Promise.all(
      Object.entries(server).map(async ([nome, configurazione]) => {
        const client = new Client({ name: "shinka", version: "1" });
        try {
          if (configurazione.type === "sdk") {
            const [lato, latoServer] = InMemoryTransport.createLinkedPair();
            await configurazione.instance.connect(latoServer);
            await client.connect(lato);
          } else {
            await client.connect(trasportoPer(configurazione, opzioni.cwd));
          }
          const strumenti: Tool[] = [];
          let cursore: string | undefined;
          do {
            const pagina = await client.listTools(cursore === undefined ? {} : { cursor: cursore });
            strumenti.push(...pagina.tools);
            cursore = pagina.nextCursor;
          } while (cursore !== undefined);
          raccolti.set(nome, {
            client,
            diretti: strumenti.filter((uno) => misura(uno) <= limite),
            estesi: strumenti.filter((uno) => misura(uno) > limite),
          });
        } catch (errore) {
          await client.close().catch(() => {});
          opzioni.alNonPartito?.(nome, errore instanceof Error ? errore.message : String(errore));
        }
      }),
    );
    // Nell'ordine in cui sono stati dati, non in quello in cui hanno risposto.
    for (const nome of Object.keys(server)) {
      const raccolto = raccolti.get(nome);
      if (raccolto !== undefined) raccolta.#raccolti.set(nome, raccolto);
    }
    return raccolta;
  }

  /** Gli spazi da dare al motore: uno per server partito, più `estesi` se qualche strumento è troppo lungo. */
  spazi(): string[] {
    const spazi = [...this.#raccolti.keys()];
    return this.#estesi().length === 0 ? spazi : [...spazi, SPAZIO_ESTESI];
  }

  #estesi(): { spazio: string; strumento: Tool }[] {
    return [...this.#raccolti].flatMap(([spazio, raccolto]) => raccolto.estesi.map((strumento) => ({ spazio, strumento })));
  }

  /** L'indice degli strumenti troppo lunghi, per le istruzioni del motore; nulla se non ce ne sono. */
  indice(): string | undefined {
    const estesi = this.#estesi();
    if (estesi.length === 0) return undefined;
    return [
      "# Strumenti da chiamare attraverso «estesi»",
      `Questi strumenti hanno una descrizione troppo lunga per essere dichiarati come gli altri. Per usarne uno chiama prima ${SPAZIO_ESTESI}.${STRUMENTO_DESCRIVI} con server e nome, che ti dice che cosa fa e quali argomenti vuole, poi ${SPAZIO_ESTESI}.${STRUMENTO_USA} con server, nome e argomenti. Valgono come tutti gli altri strumenti, permessi compresi.`,
      ...estesi.map(({ spazio, strumento }) => `- ${spazio}.${strumento.name}: ${inBreve(strumento.description)}`),
    ].join("\n");
  }

  /** Il server da offrire al motore per uno spazio: nuovo a ogni collegamento. */
  serverPer(spazio: string): Collegabile | undefined {
    if (spazio === SPAZIO_ESTESI) return this.#estesi().length === 0 ? undefined : this.#serverEstesi();
    const raccolto = this.#raccolti.get(spazio);
    if (raccolto === undefined) return undefined;
    const server = new Server({ name: spazio, version: "1" }, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: raccolto.diretti }));
    server.setRequestHandler(CallToolRequestSchema, async (richiesta) => this.chiama(spazio, richiesta.params.name, richiesta.params.arguments ?? {}));
    return server;
  }

  /** Chiama uno strumento di uno spazio, diretto o esteso. */
  async chiama(spazio: string, nome: string, argomenti: Record<string, unknown>): Promise<CallToolResult> {
    const raccolto = this.#raccolti.get(spazio);
    if (raccolto === undefined || ![...raccolto.diretti, ...raccolto.estesi].some((uno) => uno.name === nome)) {
      return { content: [{ type: "text", text: `Lo strumento ${spazio}.${nome} non c'è.` }], isError: true };
    }
    return (await raccolto.client.callTool({ name: nome, arguments: argomenti }, undefined, { timeout: DURATA_CHIAMATA_MS })) as CallToolResult;
  }

  #serverEstesi(): Server {
    const estesi = this.#estesi();
    const server = new Server({ name: SPAZIO_ESTESI, version: "1" }, { capabilities: { tools: {} } });
    const spazi = [...new Set(estesi.map((voce) => voce.spazio))];
    const quale = {
      server: { type: "string", enum: spazi, description: "Lo spazio (il server) dello strumento, come nell'indice delle istruzioni." },
      nome: { type: "string", description: "Il nome dello strumento, come nell'indice." },
    };
    server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [
        {
          name: STRUMENTO_DESCRIVI,
          description: "Dice che cosa fa uno degli strumenti elencati nell'indice «estesi» delle istruzioni e quali argomenti vuole, con il suo schema JSON. Chiamalo prima di usarlo.",
          inputSchema: { type: "object", properties: quale, required: ["server", "nome"] },
        },
        {
          name: STRUMENTO_USA,
          description: "Chiama uno degli strumenti elencati nell'indice «estesi» delle istruzioni, con gli argomenti che il suo schema vuole.",
          inputSchema: {
            type: "object",
            properties: { ...quale, argomenti: { type: "object", description: "Gli argomenti dello strumento, come li vuole il suo schema." } },
            required: ["server", "nome", "argomenti"],
          },
        },
      ],
    }));
    server.setRequestHandler(CallToolRequestSchema, async (richiesta) => {
      const argomenti = (richiesta.params.arguments ?? {}) as { server?: unknown; nome?: unknown; argomenti?: unknown };
      const spazio = String(argomenti.server ?? "");
      const nome = String(argomenti.nome ?? "");
      if (richiesta.params.name === STRUMENTO_DESCRIVI) {
        const trovato = estesi.find((voce) => voce.spazio === spazio && voce.strumento.name === nome)?.strumento;
        if (trovato === undefined) return { content: [{ type: "text", text: `Nell'indice non c'è ${spazio}.${nome}.` }], isError: true };
        return { content: [{ type: "text", text: `${trovato.description ?? ""}\n\nArgomenti (schema JSON):\n${JSON.stringify(trovato.inputSchema)}` }] };
      }
      if (richiesta.params.name === STRUMENTO_USA) {
        const dati = typeof argomenti.argomenti === "object" && argomenti.argomenti !== null ? (argomenti.argomenti as Record<string, unknown>) : {};
        return this.chiama(spazio, nome, dati);
      }
      return { content: [{ type: "text", text: `Lo strumento ${richiesta.params.name} non c'è.` }], isError: true };
    });
    return server;
  }

  async chiudi(): Promise<void> {
    await Promise.all([...this.#raccolti.values()].map((raccolto) => raccolto.client.close().catch(() => {})));
    this.#raccolti.clear();
  }
}
