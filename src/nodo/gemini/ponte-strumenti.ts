/**
 * Il ponte degli strumenti di Shinka verso Gemini (ADR 0075). Antigravity CLI accetta solo server
 * MCP da avviare come processi, mentre gli strumenti di Shinka vivono nel processo della
 * conversazione. Questo è il processo che Antigravity avvia: si collega alla conversazione su
 * 127.0.0.1, con un gettone che solo lei conosce, e passa i messaggi MCP avanti e indietro.
 *
 * Lato conversazione, `PonteStrumenti` apre la porta e, per ogni processo che si collega, fa
 * nascere il server dello spazio chiesto e lo collega al processo.
 */

import type { McpServerConfig } from "@anthropic-ai/claude-agent-sdk";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { connect, createServer, type Server, type Socket } from "node:net";
import { fileURLToPath } from "node:url";

/** Il file di questo ponte, da far avviare ad Antigravity con Node. */
export const PERCORSO_DEL_PONTE = fileURLToPath(import.meta.url);

/** Un server MCP come lo vuole `session/new` di ACP: un processo con le sue variabili. */
export interface ServerMcpAcp {
  name: string;
  command: string;
  args: string[];
  env: { name: string; value: string }[];
}

export class PonteStrumenti {
  readonly #server: Server;
  readonly #gettone = randomBytes(24).toString("hex");
  readonly #crea: (spazio: string) => McpServerConfig | undefined;
  readonly #aperti = new Set<Socket>();
  #porta = 0;

  private constructor(crea: (spazio: string) => McpServerConfig | undefined) {
    this.#crea = crea;
    this.#server = createServer((socket) => this.#collegato(socket));
  }

  /** Apre la porta. `crea` fa nascere il server di uno spazio, nuovo per ogni collegamento. */
  static async apri(crea: (spazio: string) => McpServerConfig | undefined): Promise<PonteStrumenti> {
    const ponte = new PonteStrumenti(crea);
    await new Promise<void>((risolvi, rifiuta) => {
      ponte.#server.once("error", rifiuta);
      ponte.#server.listen(0, "127.0.0.1", () => risolvi());
    });
    const indirizzo = ponte.#server.address();
    ponte.#porta = typeof indirizzo === "object" && indirizzo !== null ? indirizzo.port : 0;
    return ponte;
  }

  /** Il server MCP da dare ad Antigravity per uno spazio di strumenti. */
  serverPer(spazio: string): ServerMcpAcp {
    return {
      name: spazio,
      command: process.execPath,
      args: [PERCORSO_DEL_PONTE],
      env: [
        { name: "SHINKA_PONTE_PORTA", value: String(this.#porta) },
        { name: "SHINKA_PONTE_GETTONE", value: this.#gettone },
        { name: "SHINKA_PONTE_SPAZIO", value: spazio },
      ],
    };
  }

  chiudi(): void {
    for (const socket of this.#aperti) socket.destroy();
    this.#server.close();
  }

  #collegato(socket: Socket): void {
    this.#aperti.add(socket);
    socket.on("close", () => this.#aperti.delete(socket));
    socket.on("error", () => socket.destroy());
    let letto = Buffer.alloc(0);
    const allaPrimaRiga = (dati: Buffer): void => {
      letto = Buffer.concat([letto, dati]);
      const fine = letto.indexOf("\n");
      if (fine < 0) {
        if (letto.length > 4096) socket.destroy();
        return;
      }
      socket.off("data", allaPrimaRiga);
      socket.pause();
      const resto = letto.subarray(fine + 1);
      let saluto: { gettone?: unknown; spazio?: unknown };
      try {
        saluto = JSON.parse(letto.subarray(0, fine).toString("utf8")) as typeof saluto;
      } catch {
        socket.destroy();
        return;
      }
      const atteso = Buffer.from(this.#gettone);
      const dato = Buffer.from(typeof saluto.gettone === "string" ? saluto.gettone : "");
      const configurazione = typeof saluto.spazio === "string" ? this.#crea(saluto.spazio) : undefined;
      if (dato.length !== atteso.length || !timingSafeEqual(dato, atteso) || configurazione === undefined || configurazione.type !== "sdk" || !("instance" in configurazione)) {
        socket.destroy();
        return;
      }
      if (resto.length > 0) socket.unshift(resto);
      void configurazione.instance.connect(new StdioServerTransport(socket, socket)).then(() => socket.resume());
    };
    socket.on("data", allaPrimaRiga);
  }
}

/** Il processo avviato da Antigravity: si collega alla conversazione e passa i messaggi. */
function ponte(): void {
  const porta = Number(process.env.SHINKA_PONTE_PORTA);
  const gettone = process.env.SHINKA_PONTE_GETTONE ?? "";
  const spazio = process.env.SHINKA_PONTE_SPAZIO ?? "";
  const socket = connect(porta, "127.0.0.1", () => {
    socket.write(`${JSON.stringify({ gettone, spazio })}\n`);
    process.stdin.pipe(socket);
    socket.pipe(process.stdout);
  });
  socket.on("error", () => process.exit(1));
  socket.on("close", () => process.exit(0));
  process.stdin.on("end", () => socket.end());
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) ponte();
