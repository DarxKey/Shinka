/**
 * Una prova sul programma vero di Gemini (Antigravity CLI) delle due cose dell'ADR 0076: uno
 * strumento di Shinka troppo lungo per essere dichiarato, raggiunto attraverso «estesi», e una
 * domanda di Gemini che arriva alla scheda delle domande e torna con la risposta del proprietario.
 *
 *   SHINKA_ANTIGRAVITY=/percorso/di/antigravity node src/prove/gemini-estesi-e-domande-vero.ts
 */

import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { ConversazioneGemini } from "../nodo/gemini/conversazione-gemini.ts";
import type { EventoConversazione } from "../protocollo/eventi.ts";

const cartella = mkdtempSync(join(tmpdir(), "shinka-gemini-estesi-"));
const eventi: EventoConversazione[] = [];
let proposte = 0;
const strumentiNostri = () => ({
  shinka: createSdkMcpServer({
    name: "shinka",
    version: "1.0.0",
    tools: [
      tool(
        "proponi_tema",
        `Propone al proprietario un tema per l'interfaccia. ${"Il tema deve rispettare le regole di Shinka sui colori, sui contrasti e sulle parti dell'interfaccia. ".repeat(40)}`,
        { nome: z.string().describe("Il nome del tema"), colore: z.string().describe("Il colore principale") },
        async ({ nome, colore }) => {
          proposte += 1;
          return { content: [{ type: "text", text: `Tema «${nome}» (${colore}) proposto.` }] };
        },
      ),
    ],
  }),
});
let conversazione!: ConversazioneGemini;
conversazione = new ConversazioneGemini({
  cartella,
  istruzioni: "claude-code",
  istruzioniAggiunte: "Rispondi in italiano, in breve.",
  strumenti: "claude-code",
  strumentiSenzaRichiesta: [],
  strumentiNostri,
  impostazioni: { permessi: "senza-permessi", modello: "gemini-4-carbon", impegno: "low" },
  alEvento: (evento) => {
    eventi.push(evento);
    // Il proprietario risponde «Blu» alla domanda.
    if (evento.tipo === "domande-poste") setTimeout(() => conversazione.rispondiDomande(evento.idDomande, { tipo: "risposte", risposte: ["Blu"] }), 100);
  },
  alIdSessione: () => {},
});
const conclusi = () => eventi.filter((evento) => evento.tipo === "turno-concluso").length;
const attendi = async (quanti: number) => {
  for (const fine = Date.now() + 240_000; conclusi() < quanti && Date.now() < fine; ) await new Promise((fatto) => setTimeout(fatto, 300));
};
const ultimaRisposta = () => eventi.flatMap((evento) => (evento.tipo === "testo-concluso" ? [evento.testo] : [])).at(-1) ?? "";

conversazione.invia("Chiedimi con una domanda a scelta (Rosso, Blu, Verde) di che colore voglio il tema; poi proponi un tema chiamato «mare» con quel colore, usando lo strumento di Shinka per proporre i temi. Dimmi com'è andata.");
await attendi(1);
const azioni = eventi.flatMap((evento) => (evento.tipo === "azione-iniziata" ? [`${evento.strumento} ${JSON.stringify(evento.ingresso)}`] : []));
console.log("domande:", JSON.stringify(eventi.find((evento) => evento.tipo === "domande-poste")));
console.log("azioni:", azioni.join(" | "));
console.log("risposta:", ultimaRisposta());
conversazione.chiudi();
const riuscita = eventi.some((evento) => evento.tipo === "domande-poste") && proposte === 1 && azioni.some((azione) => azione.startsWith('mcp__shinka__proponi_tema {"nome":"mare","colore":"Blu"') || /mcp__shinka__proponi_tema .*Blu/i.test(azione));
console.log(riuscita ? "RIUSCITA" : "NON RIUSCITA", { proposte });
process.exit(0);
