/**
 * Unico punto in cui Shinka sceglie come l'harness si autentica.
 * Vedi shinka.md, sezione 3: la fonte di autenticazione si sceglie in un solo punto del codice.
 */

export type FonteAutenticazione = "abbonamento" | "api-key";

/** Variabile d'ambiente che sceglie la fonte. Assente o vuota significa abbonamento. */
export const VARIABILE_FONTE = "SHINKA_AUTENTICAZIONE";

/** Credenziali a consumo: se arrivano all'harness hanno la precedenza sul login del piano. */
const VARIABILI_A_CONSUMO = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"] as const;

type Ambiente = Record<string, string | undefined>;

export function fonteConfigurata(ambiente: Ambiente = process.env): FonteAutenticazione {
  const valore = ambiente[VARIABILE_FONTE]?.trim().toLowerCase();
  if (valore === undefined || valore === "" || valore === "abbonamento") return "abbonamento";
  if (valore === "api-key") return "api-key";
  throw new Error(
    `${VARIABILE_FONTE} deve valere "abbonamento" oppure "api-key", ma vale "${valore}".`,
  );
}

/**
 * Ambiente da passare al processo dell'harness.
 *
 * Con l'abbonamento le credenziali a consumo vengono tolte: una chiave dimenticata
 * nell'ambiente sposterebbe la spesa sul consumo senza che nessuno se ne accorga.
 */
export function ambientePerHarness(
  fonte: FonteAutenticazione,
  ambiente: Ambiente = process.env,
): Ambiente {
  const risultato: Ambiente = { ...ambiente };
  if (fonte === "abbonamento") {
    for (const nome of VARIABILI_A_CONSUMO) delete risultato[nome];
  }
  return risultato;
}

/**
 * Controlla che la sessione usi davvero la fonte configurata.
 *
 * `sorgenteChiave` è il campo `apiKeySource` del messaggio di avvio dell'harness:
 * vale "none" quando non c'è alcuna API key e la sessione usa il login del piano.
 */
export function verificaFonte(attesa: FonteAutenticazione, sorgenteChiave: string): void {
  const senzaChiave = sorgenteChiave === "none";
  if (attesa === "abbonamento" && !senzaChiave) {
    throw new Error(
      `Shinka è configurato per l'abbonamento, ma la sessione usa una API key (${sorgenteChiave}).`,
    );
  }
  if (attesa === "api-key" && senzaChiave) {
    throw new Error("Shinka è configurato per una API key, ma la sessione non ne ha trovata nessuna.");
  }
}

/** Il server di un modello locale a cui una conversazione parla al posto di Anthropic (ADR 0051). */
export interface ServerDelModelloLocale {
  indirizzo: string;
  modello: string;
  contesto: number;
  uscita: number;
  /** La chiave che il server vuole, se è in rete (ADR 0053). */
  chiave?: string;
  /** Vero solo se è accertato che il server regge Tool Search (ADR 0084). */
  ricercaStrumenti?: true;
}

/**
 * Ambiente da passare al processo dell'harness che parla con un modello locale: l'indirizzo del
 * server, un gettone che il server non controlla, e il modello per ogni ruolo. Qui il piano non c'è
 * e una chiave a consumo non serve: quelle dell'ambiente si tolgono, perché non escano dalla macchina.
 *
 * Tool Search è spento (ADR 0084): con Tool Search Claude Code manda blocchi `tool_reference`, che i
 * template di llama.cpp non conoscono (Inkling 2 Mini rispondeva HTTP 500, e Claude Code ritenta solo
 * dopo un 400 o un 422). Spento, ogni strumento MCP arriva con il suo schema intero, e in una sessione
 * ripresa Claude Code stesso sostituisce i `tool_reference` di prima con un testo. Si accende solo
 * per un server che lo regge, segnato nella definizione.
 */
export function ambientePerModelloLocale(server: ServerDelModelloLocale, ambiente: Ambiente = process.env): Ambiente {
  const risultato: Ambiente = { ...ambiente };
  for (const nome of VARIABILI_A_CONSUMO) delete risultato[nome];
  return {
    ...risultato,
    ANTHROPIC_BASE_URL: server.indirizzo,
    // Un server in rete vuole la sua chiave; uno solo su questa macchina non controlla il gettone.
    ANTHROPIC_AUTH_TOKEN: server.chiave ?? "modello-locale",
    ANTHROPIC_MODEL: server.modello,
    ANTHROPIC_DEFAULT_OPUS_MODEL: server.modello,
    ANTHROPIC_DEFAULT_SONNET_MODEL: server.modello,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: server.modello,
    CLAUDE_CODE_SUBAGENT_MODEL: server.modello,
    CLAUDE_CODE_MAX_CONTEXT_TOKENS: String(server.contesto),
    CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(server.uscita),
    API_TIMEOUT_MS: "3600000",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    ENABLE_TOOL_SEARCH: server.ricercaStrumenti === true ? "true" : "false",
  };
}
