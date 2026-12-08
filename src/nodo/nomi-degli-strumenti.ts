/**
 * I nomi degli strumenti di base in ciascun motore (ADR 0077). Le istruzioni di Shinka li chiamano
 * con i nomi di Claude Code (Bash, Read, AskUserQuestion…); un motore che li chiama in un altro modo
 * riceve, in fondo alle istruzioni, la tabella che li traduce. Per Claude non serve.
 */

import type { Motore } from "../protocollo/impostazioni.ts";

/** Per ogni nome di Claude Code, che cosa usare in quel motore. */
const NOMI: Partial<Record<Motore, Record<string, string>>> = {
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
