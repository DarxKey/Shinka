/**
 * Una prova sull'app-server vero di Codex dei comandi in sfondo (ADR 0073): Codex avvia un comando
 * con lo strumento di Shinka e chiude il turno; quando il comando finisce Shinka glielo dice, e
 * Codex riprende da solo e riferisce l'esito. Usa poche risposte brevi, con l'accesso ChatGPT di
 * questo ambiente.
 *
 *   node src/prove/codex-in-sfondo-vero.ts
 */

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConversazioneCodex } from "../nodo/codex/conversazione-codex.ts";
import type { EventoConversazione } from "../protocollo/eventi.ts";

const cartella = mkdtempSync(join(tmpdir(), "shinka-codex-sfondo-"));
const eventi: EventoConversazione[] = [];
const conversazione = new ConversazioneCodex({
  cartella,
  istruzioni: "claude-code",
  istruzioniAggiunte: "Rispondi in italiano, in breve.",
  strumenti: "claude-code",
  strumentiSenzaRichiesta: [],
  impostazioni: { permessi: "senza-permessi", impegno: "low" },
  alEvento: (evento) => eventi.push(evento),
  alIdSessione: () => {},
});
const conclusi = () => eventi.filter((evento) => evento.tipo === "turno-concluso").length;
const attendi = async (quanti: number) => {
  for (const fine = Date.now() + 240_000; conclusi() < quanti && Date.now() < fine; ) await new Promise((fatto) => setTimeout(fatto, 300));
};
const ultimaRisposta = () => eventi.flatMap((evento) => (evento.tipo === "testo-concluso" ? [evento.testo] : [])).at(-1) ?? "";

conversazione.invia("Avvia in sfondo questo comando, che dura una ventina di secondi, e poi chiudi il turno senza aspettarlo: sleep 20; echo PAROLA-MELOGRANO");
await attendi(1);
console.log("azioni:", JSON.stringify(eventi.flatMap((evento) => (evento.tipo === "azione-iniziata" ? [evento] : []))).slice(0, 600));
console.log("risposta 1:", ultimaRisposta());
const dopoIlPrimo = Date.now();
// Nessuno scrive nulla: il secondo turno deve partire da solo, quando il comando finisce.
await attendi(2);
console.log("note:", JSON.stringify(eventi.filter((evento) => evento.tipo === "nota")));
console.log(`risposta 2 (dopo ${Math.round((Date.now() - dopoIlPrimo) / 1000)} s):`, ultimaRisposta());
conversazione.chiudi();
console.log(conclusi() >= 2 && /MELOGRANO/i.test(ultimaRisposta()) ? "RIUSCITA" : "NON RIUSCITA");
process.exit(0);
