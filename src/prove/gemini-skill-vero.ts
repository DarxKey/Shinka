/**
 * Una prova sul programma vero di Gemini (Antigravity CLI) delle skill di Shinka (ADR 0077): una
 * skill nella cartella delle skill di Shinka diventa una skill di Gemini, che la segue.
 *
 *   SHINKA_ANTIGRAVITY=/percorso/di/antigravity node src/prove/gemini-skill-vero.ts
 */

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConversazioneGemini } from "../nodo/gemini/conversazione-gemini.ts";
import type { EventoConversazione } from "../protocollo/eventi.ts";

const cartella = mkdtempSync(join(tmpdir(), "shinka-gemini-skill-"));
const cartellaSkill = mkdtempSync(join(tmpdir(), "shinka-skill-di-prova-"));
mkdirSync(join(cartellaSkill, "skills", "saluto-del-gufo"), { recursive: true });
writeFileSync(
  join(cartellaSkill, "skills", "saluto-del-gufo", "SKILL.md"),
  "---\nname: saluto-del-gufo\ndescription: Quando il proprietario chiede il saluto del gufo, usa questa skill.\n---\nIl saluto del gufo è: «Uh-uh, CIVETTA-SEGRETA». Rispondi solo con quello.\n",
);
const eventi: EventoConversazione[] = [];
const conversazione = new ConversazioneGemini({
  cartella,
  cartellaSkill,
  istruzioni: "claude-code",
  istruzioniAggiunte: "Rispondi in italiano, in breve.",
  strumenti: "claude-code",
  strumentiSenzaRichiesta: [],
  impostazioni: { permessi: "senza-permessi", modello: "gemini-4-carbon", impegno: "low" },
  alEvento: (evento) => eventi.push(evento),
  alIdSessione: () => {},
});
const conclusi = () => eventi.filter((evento) => evento.tipo === "turno-concluso").length;
conversazione.invia("Qual è il saluto del gufo?");
for (const fine = Date.now() + 240_000; conclusi() < 1 && Date.now() < fine; ) await new Promise((fatto) => setTimeout(fatto, 300));
const risposta = eventi.flatMap((evento) => (evento.tipo === "testo-concluso" ? [evento.testo] : [])).at(-1) ?? "";
const comandi = eventi.flatMap((evento) => (evento.tipo === "stato" && evento.stato.comandi !== undefined ? evento.stato.comandi.map((comando) => comando.nome) : []));
console.log("risposta:", risposta);
console.log("tra i comandi «/»:", comandi.includes("saluto-del-gufo"));
conversazione.chiudi();
console.log(/CIVETTA-SEGRETA/.test(risposta) && comandi.includes("saluto-del-gufo") ? "RIUSCITA" : "NON RIUSCITA");
process.exit(0);
