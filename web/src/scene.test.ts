import { test } from "node:test";
import assert from "node:assert/strict";
import { fase, chiaveChat, leggiScene } from "./scene.ts";
import { vistaDa, frammentoDi } from "./vista.ts";

test("le scene escludono dati illeggibili e distinguono chat con lo stesso numero", () => {
  const scena = { nome: "Sviluppo", sfondo: "lago", chat: ["home:1", "abc:2:v"] };
  assert.deepEqual(leggiScene("{"), []);
  assert.deepEqual(leggiScene(JSON.stringify([scena, { ...scena, chat: [1] }, { ...scena, sfondo: "x" }])), [scena]);
  for (const tipo of ["attivita", "riquadri"] as const) assert.deepEqual(vistaDa(frammentoDi({ tipo })), { tipo });
  const chat = { numero: 2, versione: "a", nome: "P", nodo: "PC", titolo: "App", condizione: "fermo" as const };
  assert.notEqual(chiaveChat(chat), chiaveChat({ ...chat, versione: "b" }));
});

test("una richiesta ha priorità sui lavori in corso e solo una nuova conclusione torna da rivedere", () => {
  const chat = { numero: 1, versione: "a", nome: "P", nodo: "PC", titolo: "App", condizione: "fermo" as const, fine: { quando: "ora", riuscito: true, durataMs: 10 } };
  assert.equal(fase(chat), "verifica");
  assert.equal(fase(chat, "ora"), "fermo");
  assert.equal(fase({ ...chat, condizione: "aspetta-te", incarico: "Modello" }), "attesa");
  assert.equal(fase({ ...chat, programmati: ["Backup"] }), "lavoro");
  assert.equal(fase({ ...chat, inSfondo: 1 }), "lavoro");
});
