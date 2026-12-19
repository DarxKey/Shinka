/**
 * I sondaggi asincroni di Codex dall'inizio alla fine (ADR 0088): un progetto su un nodo vero, con
 * il motore Codex e il suo app-server finto. Codex pone il sondaggio e chiude subito il turno, come
 * ha fatto quello vero; la scheda resta aperta, e la risposta data dopo, dalla rotta del centro,
 * fa ripartire il lavoro una volta sola.
 */

import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import type { EventoConversazione } from "../protocollo/eventi.ts";
import { ConversazioneCodex } from "../nodo/codex/conversazione-codex.ts";
import { apriConversazione } from "../nodo/motore.ts";
import { allestisci, avviaNodoAccettato, finche, ID_NODO } from "../prove/banco.ts";
import { COOKIE_SESSIONE } from "./centro.ts";

const FINTO = [process.execPath, join(import.meta.dirname, "..", "prove", "app-server-finto.ts")];

test("un sondaggio asincrono di Codex resta rispondibile dal centro dopo la fine del turno, e la risposta riprende il lavoro una volta sola (ADR 0088)", async (t) => {
  const banco = await allestisci(t);
  const eventi: EventoConversazione[] = [];
  await avviaNodoAccettato(t, banco, {
    apriConversazione: (configurazione) =>
      apriConversazione(
        {
          ...configurazione,
          inattivitaMs: 100,
          alEvento: (evento) => {
            eventi.push(evento);
            configurazione.alEvento(evento);
          },
        },
        { predefinito: "codex", apri: (cfg) => new ConversazioneCodex(cfg, { comando: FINTO }) },
      ),
  });
  const progetto = await banco.lavori.crea("Overlay", ID_NODO, "Un overlay per i test.");
  const cookies = { [COOKIE_SESSIONE]: await banco.entra() };
  const chiama = (url: string, payload: Record<string, unknown>) => banco.centro.inject({ method: "POST", url, cookies, payload });
  const finiti = () => eventi.filter((evento) => evento.tipo === "turno-concluso").length;
  const detti = () => eventi.flatMap((evento) => (evento.tipo === "testo-concluso" ? [evento.testo] : []));

  // Il progetto appena nato lavora alle istruzioni di Shinka: si aspetta che finisca.
  await finche(() => eventi.length === 0 || finiti() >= eventi.filter((evento) => evento.tipo === "turno-iniziato").length, "il progetto è a riposo");
  const prima = finiti();
  assert.equal((await chiama(`/api/progetti/${progetto.id}/messaggi`, { testo: "Prima di cominciare scegli il provider" })).statusCode, 202);
  await finche(() => finiti() === prima + 1, "Codex chiude il turno subito");
  assert.ok(eventi.some((evento) => evento.tipo === "domande-poste" && evento.idDomande === "s3"));
  await new Promise((fatto) => setTimeout(fatto, 500));
  assert.equal(eventi.some((evento) => evento.tipo === "domande-chiuse"), false);

  const risposta = { risposta: { tipo: "risposte", risposte: ["Mistral"] } };
  assert.equal((await chiama(`/api/progetti/${progetto.id}/domande/s3`, risposta)).statusCode, 200);
  await finche(() => finiti() === prima + 2, "il lavoro riprende");
  assert.equal(detti().at(-1), "Riprendo il lavoro con: Risposta alle domande che mi hai fatto: Quale provider? → Mistral");
  assert.equal((await chiama(`/api/progetti/${progetto.id}/domande/s3`, risposta)).statusCode, 404);
});
