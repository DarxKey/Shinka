import assert from "node:assert/strict";
import { test } from "node:test";
import type { EventoConversazione } from "../protocollo/eventi.ts";
import { EstensioniMancanti } from "./estensioni-mancanti.ts";

test("un'estensione che non parte si dice una volta per motivo, e si dice quando torna (ADR 0087)", () => {
  const eventi: EventoConversazione[] = [];
  const mancanti = new EstensioniMancanti((evento) => eventi.push(evento));
  const vault = { nome: "notion", motivo: "Il vault è chiuso: il proprietario deve sbloccarlo." };

  mancanti.esito([]);
  assert.equal(mancanti.daRiprovare, false);
  assert.deepEqual(eventi, []);

  mancanti.esito([vault]);
  assert.equal(mancanti.daRiprovare, true);
  assert.deepEqual(eventi, [
    { tipo: "errore", messaggio: 'L\'estensione "notion" non è partita in questa conversazione: Il vault è chiuso: il proprietario deve sbloccarlo. Riprovo con il prossimo messaggio.' },
  ]);
  // Lo stesso motivo al tentativo dopo non si ripete; uno nuovo sì.
  mancanti.esito([vault]);
  assert.equal(eventi.length, 1);
  mancanti.esito([vault, { nome: "", motivo: "non hanno risposto in tempo" }]);
  assert.deepEqual(eventi.at(-1), { tipo: "errore", messaggio: "Le estensioni non sono partite in questa conversazione: non hanno risposto in tempo. Riprovo con il prossimo messaggio." });

  mancanti.esito([vault]);
  assert.deepEqual(eventi.at(-1), { tipo: "nota", testo: "Le estensioni ora sono attive in questa conversazione." });
  mancanti.esito([]);
  assert.deepEqual(eventi.at(-1), { tipo: "nota", testo: 'L\'estensione "notion" ora è attiva in questa conversazione.' });
  assert.equal(mancanti.daRiprovare, false);

  mancanti.esito([vault, { nome: "comfyui", motivo: "caduto" }]);
  mancanti.esito([]);
  assert.deepEqual(eventi.at(-1), { tipo: "nota", testo: 'Le estensioni "notion", "comfyui" ora sono attive in questa conversazione.' });
});
