/**
 * I comandi in sfondo di Shinka (ADR 0073), per ogni motore che non ne ha di suoi. Claude Code ha le
 * sue attività in sfondo, e le tiene; con un motore che non le ha, un comando lungo lanciato con «&»
 * o con Start-Process va avanti per conto suo e il modello non viene a sapere quando finisce. Qui
 * Shinka dà tre strumenti: avviare un comando che continua dopo il turno, leggerne l'uscita,
 * fermarlo. Quando il comando finisce Shinka lo dice al modello con un messaggio, che lo fa
 * riprendere da solo.
 *
 * Nulla qui dentro sa quale motore c'è: a una conversazione servono i comandi (`ComandiInSfondo`),
 * gli strumenti (`strumentiInSfondo`), le istruzioni (`ISTRUZIONI_IN_SFONDO`) e, alla fine di un
 * comando, mandare `messaggioDiFine` come un messaggio che fa rispondere.
 */

import { createSdkMcpServer, tool, type McpServerConfig } from "@anthropic-ai/claude-agent-sdk";
import { spawn, type ChildProcess } from "node:child_process";
import { z } from "zod";

const diWindows = process.platform === "win32";

/** Lo spazio degli strumenti, come lo vede il modello. */
export const SPAZIO_SFONDO = "sfondo";
/** Lo strumento che avvia: è il solo dei tre che chiede il consenso, come un comando. */
export const STRUMENTO_AVVIA = "avvia_comando";
/** Quanti comandi in sfondo può avere una conversazione nello stesso momento. */
export const IN_SFONDO_MASSIMI = 6;
/** Quanta uscita recente si tiene di ciascun comando. */
const CODA_MASSIMA = 16_000;
/** Quanta ne porta il messaggio che dice al modello che il comando è finito. */
const CODA_NEL_MESSAGGIO = 4_000;
/** Quanti comandi finiti si ricordano, per chi ne chiede ancora l'uscita. */
const FINITI_RICORDATI = 12;

export interface ComandoInSfondo {
  id: string;
  comando: string;
  descrizione: string;
  avviato: number;
  /** Manca finché gira. */
  finito?: { codice: number | null; quando: number; fermato: boolean };
  coda: string;
}

interface InCorso {
  voce: ComandoInSfondo;
  processo: ChildProcess;
  fermato: boolean;
}

function durata(ms: number): string {
  const secondi = Math.round(ms / 1000);
  return secondi < 90 ? `${secondi} secondi` : `${Math.round(secondi / 60)} minuti`;
}

/** Ciò che il modello deve sapere dei comandi in sfondo: va tra le istruzioni della conversazione. */
export const ISTRUZIONI_IN_SFONDO =
  "# Comandi in sfondo\n\nUn comando che dura a lungo e che non devi aspettare (uno scaricamento, una build lunga, un server di prova) avvialo con lo strumento avvia_comando dello spazio sfondo, non con «&», nohup o Start-Process: Shinka ti manda un messaggio [Shinka] quando finisce, con il codice di uscita e le ultime righe, e tu riprendi da lì. Dopo averlo avviato chiudi il turno dicendo al proprietario che cosa gira; non restare a interrogarlo.";

/** La nota che il proprietario legge in chat quando un comando in sfondo finisce. */
export function notaDiFine(voce: ComandoInSfondo): string {
  return `Il comando in sfondo «${voce.descrizione}» è finito: la conversazione riprende da sola.`;
}

/** Il messaggio che dice al modello com'è finito un comando in sfondo. */
export function messaggioDiFine(voce: ComandoInSfondo): string {
  const fine = voce.finito;
  const esito = fine === undefined ? "gira ancora" : fine.fermato ? "è stato fermato" : `è finito con codice di uscita ${fine.codice ?? "sconosciuto"}`;
  const coda = voce.coda.slice(-CODA_NEL_MESSAGGIO).trim();
  return (
    `[Shinka] Il comando in sfondo ${voce.id} («${voce.descrizione}») ${esito} dopo ${durata((fine?.quando ?? Date.now()) - voce.avviato)}. ` +
    "Questo messaggio viene da Shinka, non dal proprietario: riprendi il lavoro da dove lo avevi lasciato e digli com'è andata.\n" +
    (coda === "" ? "Non ha scritto nulla." : `Le ultime righe che ha scritto:\n${coda}`)
  );
}

export class ComandiInSfondo {
  readonly #cartella: string;
  readonly #allaFine: (voce: ComandoInSfondo) => void;
  readonly #inCorso = new Map<string, InCorso>();
  readonly #finiti: ComandoInSfondo[] = [];
  #prossimo = 1;

  constructor(cartella: string, allaFine: (voce: ComandoInSfondo) => void) {
    this.#cartella = cartella;
    this.#allaFine = allaFine;
  }

  /** Avvia il comando nella shell dell'ambiente, dalla cartella del progetto. Il motivo, se non si può. */
  avvia(comando: string, descrizione: string): ComandoInSfondo | { motivo: string } {
    if (this.#inCorso.size >= IN_SFONDO_MASSIMI) return { motivo: `Ci sono già ${IN_SFONDO_MASSIMI} comandi in sfondo: aspetta che uno finisca, o fermalo.` };
    const [programma, argomenti] = diWindows
      ? ["powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; ${comando}`]]
      : ["bash", ["-c", comando]];
    const voce: ComandoInSfondo = { id: `s${this.#prossimo++}`, comando, descrizione: descrizione.trim() || comando.slice(0, 80), avviato: Date.now(), coda: "" };
    // Su Linux in un gruppo suo: fermandolo si ferma anche ciò che ha avviato.
    const processo = spawn(programma, argomenti, { cwd: this.#cartella, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, detached: !diWindows });
    const inCorso: InCorso = { voce, processo, fermato: false };
    this.#inCorso.set(voce.id, inCorso);
    const aggiungi = (dati: Buffer): void => {
      voce.coda = (voce.coda + dati.toString("utf8")).slice(-CODA_MASSIMA);
    };
    processo.stdout?.on("data", aggiungi);
    processo.stderr?.on("data", aggiungi);
    let chiuso = false;
    const finisci = (codice: number | null, nota?: string): void => {
      if (chiuso) return;
      chiuso = true;
      if (nota !== undefined) voce.coda = `${voce.coda}${nota}`.slice(-CODA_MASSIMA);
      voce.finito = { codice, quando: Date.now(), fermato: inCorso.fermato };
      this.#inCorso.delete(voce.id);
      this.#finiti.push(voce);
      if (this.#finiti.length > FINITI_RICORDATI) this.#finiti.shift();
      // Fermato dal modello o con la conversazione: lo sa già, e non va risvegliato.
      if (!inCorso.fermato) this.#allaFine(voce);
    };
    processo.on("error", (errore) => finisci(null, `Il comando non è partito: ${errore.message}`));
    processo.on("close", (codice) => finisci(codice));
    return voce;
  }

  trova(id: string): ComandoInSfondo | undefined {
    return this.#inCorso.get(id)?.voce ?? this.#finiti.find((voce) => voce.id === id);
  }

  elenco(): ComandoInSfondo[] {
    return [...this.#finiti, ...[...this.#inCorso.values()].map((uno) => uno.voce)];
  }

  /** Ferma un comando e ciò che ha avviato. Falso se non gira. */
  ferma(id: string): boolean {
    const inCorso = this.#inCorso.get(id);
    if (inCorso === undefined) return false;
    inCorso.fermato = true;
    const pid = inCorso.processo.pid;
    if (pid === undefined) return true;
    if (diWindows) {
      spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }).on("error", () => {});
      return true;
    }
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      // Già finito.
    }
    return true;
  }

  /** La conversazione si chiude: i suoi comandi in sfondo si fermano, come le attività in sfondo di Claude. */
  fermaTutti(): void {
    for (const id of [...this.#inCorso.keys()]) this.ferma(id);
  }
}

function inRighe(voce: ComandoInSfondo): string {
  const stato = voce.finito === undefined ? `gira da ${durata(Date.now() - voce.avviato)}` : voce.finito.fermato ? "fermato" : `finito con codice ${voce.finito.codice ?? "sconosciuto"}`;
  return `${voce.id} · ${voce.descrizione} · ${stato}`;
}

const testo = (scritto: string, errore = false) => ({ content: [{ type: "text" as const, text: scritto }], ...(errore ? { isError: true } : {}) });

/** Gli strumenti dei comandi in sfondo, da offrire al modello accanto a quelli di Shinka. */
export function strumentiInSfondo(comandi: ComandiInSfondo): McpServerConfig {
  return createSdkMcpServer({
    name: SPAZIO_SFONDO,
    tools: [
      tool(
        STRUMENTO_AVVIA,
        "Avvia nella cartella del progetto un comando che continua anche dopo la fine del turno: uno scaricamento, una build lunga, un addestramento, un server di prova. Usalo al posto di «&», nohup o Start-Process: così Shinka ti avvisa da sola quando finisce, con il codice di uscita e le ultime righe, e tu riprendi senza che il proprietario debba chiedertelo. Torna subito con l'identificativo. Non interrogarlo a vuoto per aspettarlo: chiudi il turno dicendo al proprietario che cosa hai avviato. Il comando gira nella shell dell'ambiente (bash su Linux, PowerShell su Windows) e non può aspettare risposte dalla tastiera.",
        {
          comando: z.string().min(1).max(20_000).describe("Il comando, scritto per la shell dell'ambiente."),
          descrizione: z.string().max(300).optional().describe("Che cosa fa, in poche parole per il proprietario."),
        },
        async ({ comando, descrizione }) => {
          const esito = comandi.avvia(comando, descrizione ?? "");
          if ("motivo" in esito) return testo(esito.motivo, true);
          return testo(`Avviato in sfondo come ${esito.id}. Quando finisce ti arriva un messaggio [Shinka] con l'esito; intanto ne leggi l'uscita con leggi_comando.`);
        },
      ),
      tool(
        "leggi_comando",
        "Dice a che punto è un comando in sfondo e le ultime righe che ha scritto. Senza identificativo, elenca quelli di questa conversazione.",
        { id: z.string().max(20).optional().describe("L'identificativo dato da avvia_comando, per esempio s1.") },
        async ({ id }) => {
          if (id === undefined) return testo(comandi.elenco().map(inRighe).join("\n") || "Nessun comando in sfondo.");
          const voce = comandi.trova(id);
          if (voce === undefined) return testo(`Non c'è un comando in sfondo ${id}.`, true);
          return testo(`${inRighe(voce)}\n${voce.coda.trim() === "" ? "Non ha ancora scritto nulla." : voce.coda.trim()}`);
        },
      ),
      tool(
        "ferma_comando",
        "Ferma un comando in sfondo e ciò che ha avviato.",
        { id: z.string().max(20).describe("L'identificativo dato da avvia_comando.") },
        async ({ id }) => (comandi.ferma(id) ? testo(`Fermato ${id}.`) : testo(`Il comando ${id} non gira.`, true)),
      ),
    ],
  });
}
