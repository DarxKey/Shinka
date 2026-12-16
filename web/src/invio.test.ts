import assert from "node:assert/strict";
import { test } from "node:test";
import { conInterrompiEManda, modoDelPulsante } from "./invio.ts";

test("il pulsante manda quando c'è qualcosa da mandare, ferma Claude quando lavora e il campo è vuoto", () => {
  const base = { occupata: false, invio: false, daMandare: false, bloccata: false };
  assert.equal(modoDelPulsante(base), "spento");
  assert.equal(modoDelPulsante({ ...base, daMandare: true }), "invia");
  assert.equal(modoDelPulsante({ ...base, occupata: true }), "interrompi");
  // Mentre Claude lavora si può comunque scrivere: con un testo il pulsante manda.
  assert.equal(modoDelPulsante({ ...base, occupata: true, daMandare: true }), "invia");
  assert.equal(modoDelPulsante({ ...base, daMandare: true, invio: true }), "in-invio");
  // Dove non si può scrivere, il pulsante non fa nulla.
  assert.equal(modoDelPulsante({ ...base, bloccata: true, daMandare: true }), "spento");
});

test("«Interrompi e manda» compare solo mentre il motore lavora e c'è qualcosa da mandare (ADR 0086)", () => {
  const base = { occupata: true, invio: false, daMandare: true, bloccata: false };
  assert.equal(conInterrompiEManda(base), true);
  assert.equal(conInterrompiEManda({ ...base, occupata: false }), false);
  assert.equal(conInterrompiEManda({ ...base, daMandare: false }), false);
  assert.equal(conInterrompiEManda({ ...base, invio: true }), false);
  assert.equal(conInterrompiEManda({ ...base, bloccata: true }), false);
});
