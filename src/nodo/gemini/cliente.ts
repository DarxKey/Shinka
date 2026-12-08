/**
 * Il client di Antigravity CLI in modo ACP (Agent Client Protocol, versione 1): il processo
 * `antigravity acp`, con cui si parla in JSON-RPC 2.0 a righe su stdin e stdout. Le richieste di
 * Shinka aspettano la risposta; le notifiche (`session/update`) no; il programma a sua volta chiede
 * cose (i permessi) e aspetta la risposta di Shinka.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { programmaDiGemini, SENZA_AGGIORNAMENTI } from "./programma.ts";

/** Come Shinka risponde a una richiesta del programma: il risultato, oppure un errore. */
export type RispostaAlProgramma = { risultato: unknown } | { errore: string };

export interface OpzioniClienteAcp {
  /** Il comando che avvia il programma, senza `acp`: di solito quello scaricato da Shinka. Nei test, uno finto. */
  comando?: string[];
  cwd: string;
  env?: NodeJS.ProcessEnv;
  alNotificato(metodo: string, parametri: Record<string, unknown>): void;
  allaRichiesta(metodo: string, parametri: Record<string, unknown>): Promise<RispostaAlProgramma>;
  allaFine(motivo: string): void;
}

interface InAttesa {
  risolvi(valore: unknown): void;
  rifiuta(errore: Error): void;
  scadenza: NodeJS.Timeout | undefined;
}

/** Un errore del programma, con il suo codice JSON-RPC se c'è. */
export class ErroreGemini extends Error {
  readonly codice: number | undefined;
  constructor(messaggio: string, codice?: number) {
    super(messaggio);
    this.codice = codice;
  }
}

/** Il codice con cui il programma dice che manca l'accesso. */
export const SENZA_ACCESSO = -32000;

/** Che cosa sa fare il programma, come lo dice all'avvio. */
export interface CapacitaAcp {
  caricaSessioni: boolean;
  riprendeSessioni: boolean;
  /** Le istruzioni aggiunte a quelle di sistema, nel campo `_meta` di Antigravity. */
  istruzioniAggiunte: boolean;
}

export class ClienteAcp {
  readonly #o: OpzioniClienteAcp;
  readonly #processo: ChildProcess;
  readonly #inAttesa = new Map<number, InAttesa>();
  #prossimo = 1;
  #finito = false;
  #righeDiErrore: string[] = [];
  capacita: CapacitaAcp = { caricaSessioni: false, riprendeSessioni: false, istruzioniAggiunte: false };

  private constructor(opzioni: OpzioniClienteAcp) {
    this.#o = opzioni;
    const [programma, ...argomenti] = opzioni.comando ?? [programmaDiGemini(opzioni.env) ?? "antigravity"];
    this.#processo = spawn(programma ?? "antigravity", [...argomenti, "acp", "--disable-telemetry"], {
      cwd: opzioni.cwd,
      env: { ...(opzioni.env ?? process.env), ...SENZA_AGGIORNAMENTI },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    createInterface({ input: this.#processo.stdout! }).on("line", (riga) => this.#ricevi(riga));
    createInterface({ input: this.#processo.stderr! }).on("line", (riga) => {
      this.#righeDiErrore.push(riga.replace(/\x1b\[[0-9;]*m/g, ""));
      if (this.#righeDiErrore.length > 20) this.#righeDiErrore.shift();
    });
    this.#processo.on("error", (errore) => this.#fine(`Gemini non è partito: ${errore.message}`));
    this.#processo.on("close", (codice) => this.#fine(codice === 0 || codice === null ? "Gemini si è chiuso." : `Gemini si è chiuso con il codice ${codice}.`));
  }

  /** Avvia il programma e si presenta. */
  static async avvia(opzioni: OpzioniClienteAcp): Promise<ClienteAcp> {
    const cliente = new ClienteAcp(opzioni);
    const risposta = (await cliente.richiedi(
      "initialize",
      { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false, elicitation: { form: {} } }, clientInfo: { name: "shinka", title: "Shinka", version: "1" } },
      60_000,
    )) as { agentCapabilities?: { loadSession?: unknown; sessionCapabilities?: { resume?: unknown }; _meta?: { antigravity?: { systemPrompt?: { append?: unknown } } } } };
    const capacita = risposta.agentCapabilities;
    cliente.capacita = {
      caricaSessioni: capacita?.loadSession === true,
      riprendeSessioni: capacita?.sessionCapabilities?.resume !== undefined,
      istruzioniAggiunte: capacita?._meta?.antigravity?.systemPrompt?.append === true,
    };
    return cliente;
  }

  get aperto(): boolean {
    return !this.#finito;
  }

  richiedi(metodo: string, parametri: Record<string, unknown>, attesaMs = 120_000): Promise<unknown> {
    if (this.#finito) return Promise.reject(new ErroreGemini("Gemini non è acceso."));
    const id = this.#prossimo++;
    return new Promise((risolvi, rifiuta) => {
      const scadenza =
        attesaMs === 0
          ? undefined
          : setTimeout(() => {
              this.#inAttesa.delete(id);
              rifiuta(new ErroreGemini(`Gemini non ha risposto a ${metodo}.`));
            }, attesaMs);
      scadenza?.unref();
      this.#inAttesa.set(id, { risolvi, rifiuta, scadenza });
      this.#scrivi({ jsonrpc: "2.0", id, method: metodo, params: parametri });
    });
  }

  notifica(metodo: string, parametri: Record<string, unknown>): void {
    if (!this.#finito) this.#scrivi({ jsonrpc: "2.0", method: metodo, params: parametri });
  }

  chiudi(): void {
    if (this.#finito) return;
    this.#processo.stdin?.end();
    this.#processo.kill();
    this.#fine("Chiuso da Shinka.");
  }

  #scrivi(messaggio: Record<string, unknown>): void {
    this.#processo.stdin?.write(`${JSON.stringify(messaggio)}\n`);
  }

  #ricevi(riga: string): void {
    let messaggio: Record<string, unknown>;
    try {
      messaggio = JSON.parse(riga) as Record<string, unknown>;
    } catch {
      return;
    }
    const { id, method, params } = messaggio;
    const parametri = (typeof params === "object" && params !== null ? params : {}) as Record<string, unknown>;
    if (typeof method === "string" && id !== undefined && id !== null) {
      void this.#o
        .allaRichiesta(method, parametri)
        .catch((errore: unknown): RispostaAlProgramma => ({ errore: errore instanceof Error ? errore.message : String(errore) }))
        .then((risposta) =>
          this.#scrivi("risultato" in risposta ? { jsonrpc: "2.0", id, result: risposta.risultato } : { jsonrpc: "2.0", id, error: { code: -32603, message: risposta.errore } }),
        );
      return;
    }
    if (typeof method === "string") {
      this.#o.alNotificato(method, parametri);
      return;
    }
    if (typeof id !== "number") return;
    const inAttesa = this.#inAttesa.get(id);
    if (inAttesa === undefined) return;
    this.#inAttesa.delete(id);
    if (inAttesa.scadenza !== undefined) clearTimeout(inAttesa.scadenza);
    const errore = messaggio.error as { message?: unknown; code?: unknown } | undefined;
    if (errore !== undefined) inAttesa.rifiuta(new ErroreGemini(typeof errore.message === "string" ? errore.message : "Errore di Gemini.", typeof errore.code === "number" ? errore.code : undefined));
    else inAttesa.risolvi(messaggio.result);
  }

  #fine(motivo: string): void {
    if (this.#finito) return;
    this.#finito = true;
    const dettaglio = this.#righeDiErrore.filter((riga) => /error|errore/i.test(riga)).at(-1);
    const completo = dettaglio === undefined ? motivo : `${motivo} ${dettaglio}`;
    for (const inAttesa of this.#inAttesa.values()) {
      if (inAttesa.scadenza !== undefined) clearTimeout(inAttesa.scadenza);
      inAttesa.rifiuta(new ErroreGemini(completo));
    }
    this.#inAttesa.clear();
    this.#o.allaFine(completo);
  }
}
