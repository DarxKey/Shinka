/** Prova con l'accesso ChatGPT dell'ambiente. Usa una cartella temporanea e risponde alla scheda. */
import { createSdkMcpServer } from "@anthropic-ai/claude-agent-sdk";
import { strumentoTitolo } from "../nodo/strumenti-comuni.ts";
import { ISTRUZIONI_TITOLO } from "../protocollo/chat-parallele.ts";
import { ISTRUZIONI_DOMANDE } from "../nodo/nomi-degli-strumenti.ts";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConversazioneCodex } from "../nodo/codex/conversazione-codex.ts";
import type { EventoConversazione } from "../protocollo/eventi.ts";

const cartella = await mkdtemp(join(tmpdir(), "shinka-sondaggio-"));
const eventi: EventoConversazione[] = [];
const conversazione = new ConversazioneCodex({
  cartella,
  istruzioni: "claude-code",
  istruzioniAggiunte: [ISTRUZIONI_TITOLO, ISTRUZIONI_DOMANDE].join("\n\n"),
  strumenti: "claude-code",
  strumentiSenzaRichiesta: ["mcp__shinka__intitola_chat"],
  strumentiNostri: () => ({
    shinka: createSdkMcpServer({
      name: "shinka", version: "1.0.0",
      tools: [strumentoTitolo((evento) => { eventi.push(evento); console.log(evento); })],
    }),
  }),
  impostazioni: { permessi: "chiedi", impegno: "low" },
  alIdSessione: () => {},
  alEvento: (evento) => {
    eventi.push(evento);
    if (evento.tipo === "domande-poste") {
      console.log(evento.domande);
      queueMicrotask(() => conversazione.rispondiDomande(evento.idDomande, { tipo: "risposte", risposte: ["Blu"] }));
    }
    if (evento.tipo === "errore" || evento.tipo === "turno-concluso" || evento.tipo === "testo-concluso") console.log(evento);
  },
});
try {
  conversazione.invia("Prima di procedere chiedimi di scegliere fra Rosso e Blu. Dopo la mia scelta rispondi solo col colore scelto.");
  for (const fine = Date.now() + 90000; Date.now() < fine && !eventi.some(e => e.tipo === "turno-concluso"); )
    await new Promise(fatto => setTimeout(fatto, 100));
  assert.ok(eventi.some(e => e.tipo === "titolo-chat"));
  assert.ok(eventi.some(e => e.tipo === "domande-poste" && e.domande[0]?.opzioni.length === 2));
  assert.ok(eventi.some(e => e.tipo === "testo-concluso" && /^blu[.!]?$/i.test(e.testo.trim())));
} finally {
  conversazione.chiudi();
  await rm(cartella, { recursive: true, force: true });
}
