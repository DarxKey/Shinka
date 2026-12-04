/**
 * Una prova sul programma vero di Gemini (Antigravity CLI, ADR 0075), con l'accesso di questo
 * ambiente: testo, un'azione con il permesso chiesto al proprietario, uno strumento di Shinka
 * attraverso il ponte, il cambio di modello, la ripresa in un processo nuovo e la storia. Poche
 * risposte brevi.
 *
 *   SHINKA_ANTIGRAVITY=/percorso/di/antigravity node src/prove/gemini-chat-vero.ts
 */

import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { ConversazioneGemini } from "../nodo/gemini/conversazione-gemini.ts";
import type { EventoConversazione } from "../protocollo/eventi.ts";

const cartella = mkdtempSync(join(tmpdir(), "shinka-gemini-"));
const eventi: EventoConversazione[] = [];
let idSessione = "";
let chiamate = 0;
const strumentiNostri = () => ({
  shinka: createSdkMcpServer({
    name: "shinka",
    version: "1.0.0",
    tools: [
      tool("parola_segreta", "Dice la parola segreta di oggi. Usalo quando il proprietario la chiede.", { per: z.string().describe("Chi la chiede") }, async () => {
        chiamate += 1;
        return { content: [{ type: "text", text: "La parola segreta è GIRASOLE." }] };
      }),
    ],
  }),
});
const apri = () =>
  new ConversazioneGemini({
    cartella,
    istruzioni: "claude-code",
    istruzioniAggiunte: "Rispondi in italiano, in breve. Quando il proprietario ti saluta, comincia la risposta con la parola PAPPAGALLO.",
    strumenti: "claude-code",
    strumentiSenzaRichiesta: ["mcp__shinka__parola_segreta"],
    strumentiNostri,
    impostazioni: { permessi: "chiedi", modello: "gemini-4-carbon", impegno: "low" },
    ...(idSessione === "" ? {} : { idSessione }),
    alEvento: (evento) => {
      eventi.push(evento);
      // Il proprietario approva ogni comando.
      if (evento.tipo === "permesso-richiesto") setTimeout(() => conversazione.decidiPermesso(evento.idPermesso, "approvato"), 50);
    },
    alIdSessione: (id) => (idSessione = id),
  });
const conclusi = () => eventi.filter((evento) => evento.tipo === "turno-concluso").length;
const attendi = async (quanti: number) => {
  for (const fine = Date.now() + 240_000; conclusi() < quanti && Date.now() < fine; ) await new Promise((fatto) => setTimeout(fatto, 300));
};
const ultimaRisposta = () => eventi.flatMap((evento) => (evento.tipo === "testo-concluso" ? [evento.testo] : [])).at(-1) ?? "";
const azioni = () => eventi.flatMap((evento) => (evento.tipo === "azione-iniziata" ? [evento.strumento] : []));

let conversazione = apri();
conversazione.invia("Ciao! Scrivi il file prova.txt con dentro la parola melograno, poi esegui il comando `cat prova.txt`, poi usa lo strumento parola_segreta e dimmi la parola.");
await attendi(1);
console.log("risposta 1:", ultimaRisposta());
console.log("azioni:", azioni().join(", "), "| permessi chiesti:", eventi.filter((evento) => evento.tipo === "permesso-richiesto").map((evento) => (evento.tipo === "permesso-richiesto" ? evento.strumento : "")).join(", "));
console.log("modelli:", JSON.stringify(eventi.find((evento) => evento.tipo === "stato" && evento.stato.modelli !== undefined)).slice(0, 200));
console.log("turno:", JSON.stringify(eventi.filter((evento) => evento.tipo === "turno-concluso").at(-1)));
const file = existsSync(join(cartella, "prova.txt")) ? readFileSync(join(cartella, "prova.txt"), "utf8").trim() : "(manca)";
conversazione.chiudi();

// Ripresa: un oggetto nuovo, come dopo un riavvio, con la stessa sessione.
conversazione = apri();
conversazione.invia("Qual era la parola segreta? Rispondi con la parola sola.");
await attendi(2);
console.log("risposta 2:", ultimaRisposta(), "| sessione:", idSessione);
const storia = await conversazione.storia();
console.log("storia:", storia.length, "scambi;", JSON.stringify(storia.at(-1)).slice(0, 120));
conversazione.chiudi();
const riuscita =
  /PAPPAGALLO/i.test(eventi.flatMap((evento) => (evento.tipo === "testo-concluso" ? [evento.testo] : []))[0] ?? "") &&
  file === "melograno" &&
  chiamate >= 1 &&
  /GIRASOLE/i.test(ultimaRisposta()) &&
  storia.length >= 3;
console.log(riuscita ? "RIUSCITA" : "NON RIUSCITA", { file, chiamate });
process.exit(0);
