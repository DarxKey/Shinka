/**
 * Traduce gli aggiornamenti di Antigravity CLI in modo ACP (`session/update`) negli eventi di
 * conversazione di Shinka. Le azioni prendono i nomi degli strumenti che l'interfaccia già conosce:
 * un comando è "Bash", una scrittura "Write", uno strumento di Shinka "mcp__shinka__…".
 */

import type { EventoConversazione } from "../../protocollo/eventi.ts";
import { IMPEGNI, type ComandoDisponibile, type Impegno, type ModelloDisponibile } from "../../protocollo/impostazioni.ts";
import { SPAZIO_ESTESI, STRUMENTO_USA } from "../raccolta-strumenti.ts";
import { LIMITE_ESITO } from "../traduzione.ts";

/** Lo strumento di Antigravity che pone domande al proprietario: le mostra la scheda di Shinka, non un'azione. */
export const STRUMENTO_DOMANDE_GEMINI = "ask_question";

type Campi = Record<string, unknown>;

const testo = (valore: unknown): string => (typeof valore === "string" ? valore : "");

/** Gli argomenti di uno strumento senza il riassunto che Antigravity vi aggiunge per sé. */
function senzaRiassunto(argomenti: unknown): Campi {
  if (typeof argomenti !== "object" || argomenti === null) return {};
  const { toolSummary: _riassunto, ...resto } = argomenti as Campi;
  return resto;
}

/**
 * Lo strumento e l'ingresso con cui un'azione di Antigravity si mostra in Shinka. `spazi` sono gli
 * spazi di strumenti MCP dati alla sessione: «mcp_shinka_ricorda» diventa «mcp__shinka__ricorda».
 */
export function azioneDi(chiamata: Campi, spazi: readonly string[]): { strumento: string; ingresso: unknown } {
  const nome = testo(chiamata.name);
  const argomenti = senzaRiassunto(chiamata.rawInput ?? chiamata.args);
  const percorso = testo(argomenti.Path ?? argomenti.AbsolutePath ?? argomenti.TargetFile ?? (chiamata.locations as { path?: unknown }[] | undefined)?.[0]?.path);
  for (const spazio of [...spazi].sort((a, b) => b.length - a.length)) {
    const prefisso = `mcp_${spazio}_`;
    if (!nome.startsWith(prefisso)) continue;
    const strumento = nome.slice(prefisso.length);
    // Uno strumento esteso si mostra, e si consente, come se fosse chiamato direttamente (ADR 0076).
    if (spazio === SPAZIO_ESTESI && strumento === STRUMENTO_USA && typeof argomenti.server === "string" && typeof argomenti.nome === "string") {
      return { strumento: `mcp__${argomenti.server}__${argomenti.nome}`, ingresso: argomenti.argomenti ?? {} };
    }
    return { strumento: `mcp__${spazio}__${strumento}`, ingresso: argomenti };
  }
  switch (chiamata.kind) {
    case "execute":
      return { strumento: "Bash", ingresso: { command: testo(argomenti.CommandLine ?? argomenti.command) || testo(chiamata.title), ...(typeof argomenti.Cwd === "string" ? { cwd: argomenti.Cwd } : {}) } };
    case "edit":
      return { strumento: nome === "write_file" ? "Write" : "Edit", ingresso: { file_path: percorso || testo(chiamata.title) } };
    case "read":
      return { strumento: "Read", ingresso: { file_path: percorso || testo(chiamata.title) } };
    case "search":
      return { strumento: "Grep", ingresso: { pattern: testo(argomenti.Query ?? argomenti.Pattern) || testo(chiamata.title) } };
    case "fetch":
      return { strumento: "WebFetch", ingresso: { url: testo(argomenti.Url ?? argomenti.url) || testo(chiamata.title) } };
    default:
      return { strumento: nome || testo(chiamata.title) || "Strumento", ingresso: argomenti };
  }
}

/** Com'è finita un'azione: il testo dell'esito e se è un errore. */
function esitoDi(chiamata: Campi): { esito: string; errore: boolean } {
  const parti = Array.isArray(chiamata.content) ? (chiamata.content as { type?: string; content?: { text?: unknown }; text?: unknown }[]) : [];
  const dalContenuto = parti.map((parte) => testo(parte.content?.text ?? parte.text)).filter((riga) => riga !== "").join("\n");
  const grezzo = chiamata.rawOutput;
  const dalGrezzo = typeof grezzo === "string" ? grezzo : typeof grezzo === "object" && grezzo !== null ? testo((grezzo as Campi).output) : "";
  const tutto = dalContenuto || dalGrezzo || (chiamata.status === "completed" ? "Fatto." : "");
  return { esito: tutto.length > LIMITE_ESITO ? `${tutto.slice(0, LIMITE_ESITO)}…` : tutto, errore: chiamata.status === "failed" };
}

/** I modelli che la sessione offre, con gli impegni del livello di ragionamento. */
export function modelliDiGemini(opzioni: unknown): ModelloDisponibile[] {
  const elenco = Array.isArray(opzioni) ? (opzioni as { id?: unknown; options?: unknown }[]) : [];
  const voci = (id: string): { value?: unknown; name?: unknown; description?: unknown }[] => {
    const trovata = elenco.find((voce) => voce.id === id)?.options;
    return Array.isArray(trovata) ? (trovata as { value?: unknown; name?: unknown; description?: unknown }[]) : [];
  };
  const impegni = voci("thought_level")
    .map((voce) => voce.value)
    .filter((valore): valore is Impegno => IMPEGNI.includes(valore as Impegno));
  return voci("model")
    .filter((voce) => typeof voce.value === "string")
    .map((voce) => ({
      valore: String(voce.value),
      nome: testo(voce.name) || String(voce.value),
      descrizione: testo(voce.description),
      ...(impegni.length === 0 ? {} : { impegni }),
    }));
}

/** I comandi «/» che Antigravity dice di riconoscere. */
export function comandiDiGemini(comandi: unknown): ComandoDisponibile[] {
  return (Array.isArray(comandi) ? (comandi as { name?: unknown; description?: unknown }[]) : [])
    .filter((voce) => typeof voce.name === "string" && /^[\w:.-]+$/.test(voce.name))
    .map((voce) => ({ nome: String(voce.name), descrizione: testo(voce.description).slice(0, 160) }));
}

export class TraduzioneGemini {
  readonly #spazi: () => readonly string[];
  #idTesto: string | undefined;
  #testo = "";
  #ragionamento = "";
  #numero = 0;
  readonly #inCorso = new Map<string, Campi>();

  constructor(spazi: () => readonly string[]) {
    this.#spazi = spazi;
  }

  /** L'azione di una chiamata, per una richiesta di permesso. */
  azione(chiamata: Campi): { strumento: string; ingresso: unknown } {
    const nota = this.#inCorso.get(testo(chiamata.toolCallId));
    return azioneDi({ ...nota, ...chiamata }, this.#spazi());
  }

  /** Chiude il testo e il ragionamento in corso: prima di un'azione, o alla fine del turno. */
  chiudi(): EventoConversazione[] {
    const eventi: EventoConversazione[] = [];
    if (this.#ragionamento.trim() !== "") eventi.push({ tipo: "ragionamento", idRagionamento: `r${++this.#numero}`, testo: this.#ragionamento.trim() });
    this.#ragionamento = "";
    if (this.#idTesto !== undefined) eventi.push({ tipo: "testo-concluso", idTesto: this.#idTesto, testo: this.#testo });
    this.#idTesto = undefined;
    this.#testo = "";
    return eventi;
  }

  aggiornamento(aggiornamento: Campi): EventoConversazione[] {
    switch (aggiornamento.sessionUpdate) {
      case "agent_message_chunk": {
        const frammento = testo((aggiornamento.content as Campi | undefined)?.text);
        if (frammento === "") return [];
        const eventi: EventoConversazione[] = [];
        if (this.#ragionamento.trim() !== "") {
          eventi.push({ tipo: "ragionamento", idRagionamento: `r${++this.#numero}`, testo: this.#ragionamento.trim() });
          this.#ragionamento = "";
        }
        if (this.#idTesto === undefined) {
          this.#idTesto = `t${++this.#numero}-${Date.now()}`;
          eventi.push({ tipo: "testo-iniziato", idTesto: this.#idTesto });
        }
        this.#testo += frammento;
        eventi.push({ tipo: "testo-frammento", idTesto: this.#idTesto, frammento });
        return eventi;
      }
      case "agent_thought_chunk":
        this.#ragionamento += testo((aggiornamento.content as Campi | undefined)?.text);
        return [];
      case "tool_call": {
        const id = testo(aggiornamento.toolCallId);
        if (id === "" || aggiornamento.name === STRUMENTO_DOMANDE_GEMINI) return [];
        const eventi = this.chiudi();
        this.#inCorso.set(id, aggiornamento);
        eventi.push({ tipo: "azione-iniziata", idAzione: id, ...azioneDi(aggiornamento, this.#spazi()) });
        if (aggiornamento.status === "completed" || aggiornamento.status === "failed") {
          this.#inCorso.delete(id);
          eventi.push({ tipo: "azione-conclusa", idAzione: id, ...esitoDi(aggiornamento) });
        }
        return eventi;
      }
      case "tool_call_update": {
        const id = testo(aggiornamento.toolCallId);
        if (aggiornamento.name === STRUMENTO_DOMANDE_GEMINI) return [];
        if (aggiornamento.status !== "completed" && aggiornamento.status !== "failed") {
          if (this.#inCorso.has(id)) this.#inCorso.set(id, { ...this.#inCorso.get(id), ...aggiornamento });
          return [];
        }
        const prima = this.#inCorso.get(id);
        this.#inCorso.delete(id);
        const eventi: EventoConversazione[] = prima === undefined ? [{ tipo: "azione-iniziata", idAzione: id, ...azioneDi(aggiornamento, this.#spazi()) }] : [];
        return [...eventi, { tipo: "azione-conclusa", idAzione: id, ...esitoDi({ ...prima, ...aggiornamento }) }];
      }
      case "plan": {
        const passi = Array.isArray(aggiornamento.entries) ? (aggiornamento.entries as { content?: unknown; status?: unknown }[]) : [];
        const todos = passi
          .filter((passo) => typeof passo.content === "string" && passo.content.trim() !== "")
          .map((passo) => ({ content: String(passo.content), activeForm: String(passo.content), status: passo.status === "completed" ? "completed" : passo.status === "in_progress" ? "in_progress" : "pending" }));
        return todos.length === 0 ? [] : [{ tipo: "azione-iniziata", idAzione: `piano-${++this.#numero}`, strumento: "TodoWrite", ingresso: { todos } }];
      }
      case "usage_update": {
        const usati = aggiornamento.used;
        const massimo = aggiornamento.size;
        if (typeof usati !== "number" || typeof massimo !== "number" || massimo <= 0 || usati <= 0) return [];
        return [{ tipo: "stato", stato: { contesto: { usati, massimo, percento: Math.round((usati / massimo) * 100) } } }];
      }
      case "available_commands_update":
        return [{ tipo: "stato", stato: { comandi: comandiDiGemini(aggiornamento.availableCommands) } }];
      default:
        return [];
    }
  }
}
