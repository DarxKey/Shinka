/**
 * I nomi degli strumenti di base in ciascun motore (ADR 0077). Le istruzioni di Shinka li chiamano
 * con i nomi di Claude Code (Bash, Read, AskUserQuestion…); un motore che li chiama in un altro modo
 * riceve, in fondo alle istruzioni, la tabella che li traduce. Per Claude non serve.
 */

import type { Motore } from "../protocollo/impostazioni.ts";

/** Per ogni nome di Claude Code, che cosa usare in quel motore. */
const NOMI: Partial<Record<Motore, Record<string, string>>> = {
  codex: {
    AskUserQuestion:
      "request_user_input, che aspetta la risposta; se non c'è, request_user_input_async. Per le scelte usa la scheda delle domande con opzioni, consigliata per prima. Con request_user_input_async non andare avanti sulla scelta e non sceglierla tu: chiudi il turno dicendo che aspetti la risposta, che ti arriverà come messaggio, e da lì riprendi il lavoro.",
    Bash: "exec_command",
    "Read, Glob, Grep": "exec_command con i comandi della shell dell’ambiente",
    "Write, Edit": "apply_patch",
    "TodoWrite, TaskCreate, TaskUpdate": "update_plan, se disponibile",
    "WebSearch, WebFetch": "lo strumento web disponibile nella sessione",
    ToolSearch: "cerca fra gli strumenti disponibili, anche quelli differiti",
    "Skill con «shinka:nome»": "leggi il file SKILL.md dal catalogo delle skill, oppure usa leggi_skill con il nome senza shinka:",
    "mcp__spazio__nome": "usa il nome nello spazio indicato, per esempio ricorda in shinka",
  },
  gemini: {
    Bash: "run_command",
    Read: "read_file",
    Write: "write_file",
    Edit: "edit_file",
    "Glob, Grep": "run_command, con find, ls o rg",
    AskUserQuestion: "ask_question: le domande compaiono nella scheda delle domande di Shinka, come quelle di Claude",
    "TodoWrite, TaskCreate, TaskUpdate": "update_steps",
    WebSearch: "search_web",
    WebFetch: "non c'è: usa search_web, oppure run_command con curl",
    ToolSearch: "non c'è: i tuoi strumenti sono già tutti dichiarati, e quelli troppo lunghi sono nell'indice «estesi»",
    "Skill con «shinka:nome»": "le skill di Shinka e dei plugin sono tra le tue skill con il loro nome, senza «shinka:»",
    "mcp__spazio__nome": "mcp_spazio_nome, per esempio mcp_shinka_ricorda",
  },
};

/** La parte delle istruzioni che traduce i nomi degli strumenti per quel motore; nulla se non serve. */
export function istruzioniDeiNomi(motore: Motore): string | undefined {
  const nomi = NOMI[motore];
  if (nomi === undefined) return undefined;
  return [
    "# Nomi degli strumenti in questo motore",
    "Le istruzioni qui sopra chiamano gli strumenti di base con i nomi di Claude Code. Qui hanno questi nomi:",
    ...Object.entries(nomi).map(([diClaude, qui]) => `- ${diClaude} → ${qui}`),
  ].join("\n");
}

/** In Home e nei progetti la stessa regola, tradotta per il motore della conversazione. */
export const ISTRUZIONI_DOMANDE = `# Domande al proprietario

Quando ti serve una scelta o un chiarimento, usa AskUserQuestion con opzioni brevi e la scelta consigliata per prima. Raggruppa le domande correlate. Lascia al proprietario anche la possibilità di scrivere una risposta libera. Aspetta la risposta prima di agire sulla scelta. Se la scheda non è disponibile, chiedi in chat. Per i lavori programmati segui le loro istruzioni.`;
