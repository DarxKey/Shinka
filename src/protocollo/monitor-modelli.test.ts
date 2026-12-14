import assert from "node:assert/strict";
import { test } from "node:test";
import { LetturaDelleRighe, leggiLetturaDelModello, misureDaMetriche, ripulisciRiga, RigheDelServer } from "./monitor-modelli.ts";

test("le righe si ripuliscono: niente colori, chiavi o testo di prompt e risposte (ADR 0079)", () => {
  assert.equal(ripulisciRiga("\u001b[32mmain: server is listening\u001b[0m"), "main: server is listening");
  assert.equal(ripulisciRiga("args: --api-key s3gr3t0-lungo --port 8080", ["s3gr3t0-lungo"]), "args: --api-key ••• --port 8080");
  assert.equal(ripulisciRiga('request: {"messages":[{"role":"user","content":"ciao"}]}'), undefined);
  assert.equal(ripulisciRiga("<|im_start|>user"), undefined);
  assert.equal(ripulisciRiga("   "), undefined);
  assert.equal(ripulisciRiga("x".repeat(500))?.length, 300);
});

test("dalle righe di llama-server: stato, contesto e token al secondo", () => {
  const lettura = new LetturaDelleRighe();
  lettura.leggi("load_tensors: loading model tensors");
  assert.equal(lettura.stato, "caricamento");
  lettura.leggi("main: server is listening on http://127.0.0.1:8080 - starting the main loop");
  assert.equal(lettura.stato, "pronto");
  lettura.leggi("slot update_slots: id  0 | task 7 | new prompt, n_ctx_slot = 98304, n_keep = 0, task.n_tokens = 2048");
  assert.deepEqual([lettura.stato, lettura.misure.contestoUsato, lettura.misure.contestoMassimo], ["prompt", 2048, 98304]);
  lettura.leggi("slot update_slots: id  0 | task 7 | prompt done, n_tokens = 2048, batch.n_tokens = 512");
  assert.equal(lettura.stato, "generazione");
  lettura.leggi("prompt eval time =     812.10 ms /  2048 tokens (    0.40 ms per token,  2521.86 tokens per second)");
  lettura.leggi("       eval time =    4512.33 ms /   300 tokens (   15.04 ms per token,    66.49 tokens per second)");
  assert.deepEqual([lettura.misure.promptTokS, lettura.misure.generazioneTokS], [2521.9, 66.5]);
  lettura.leggi("slot      release: id  0 | task 7 | stop processing: n_tokens = 2348, truncated = 0");
  assert.deepEqual([lettura.stato, lettura.misure.contestoUsato], ["pronto", 2348]);
  lettura.leggi("srv  load_model: error: failed to open file");
  assert.match(lettura.ultimoErrore ?? "", /failed to open/);
});

test("le metriche di llama-server con --metrics, e il buffer delle righe limitato e numerato", () => {
  assert.deepEqual(
    misureDaMetriche("# HELP x\nllamacpp:prompt_tokens_seconds 1234.56\nllamacpp:predicted_tokens_seconds 70.04\nllamacpp:requests_processing 1\nllamacpp:requests_deferred 0\nllamacpp:altro NaN"),
    { promptTokS: 1234.6, generazioneTokS: 70, richiesteInCorso: 1, richiesteInAttesa: 0 },
  );
  const righe = new RigheDelServer();
  righe.aggiungi("uno\ndu");
  righe.aggiungi("e\r\ntre\n");
  assert.deepEqual(righe.dopo(0), [{ n: 1, testo: "uno" }, { n: 2, testo: "due" }, { n: 3, testo: "tre" }]);
  for (let i = 0; i < 500; i += 1) righe.aggiungi(`riga ${i}\n`);
  assert.equal(righe.ultima, 503);
  assert.equal(righe.dopo(0).length, 150);
  assert.equal(righe.dopo(0).at(-1)?.testo, "riga 499");
});

test("una lettura arrivata da un nodo si controlla: campi sbagliati fuori", () => {
  assert.equal(leggiLetturaDelModello({ nome: "qwen", modello: "q", stato: "boh", porta: 1 }), undefined);
  const letta = leggiLetturaDelModello({ nome: "qwen", modello: "q", stato: "pronto", porta: 8080, misure: { contestoUsato: 10, fonti: ["righe", 3] }, console: { disponibile: true, righe: [{ n: 1, testo: "ok" }, { n: "x" }], ultima: 1 }, processo: { pid: 5, cpu: "molto" } });
  assert.deepEqual(letta, { nome: "qwen", modello: "q", stato: "pronto", porta: 8080, misure: { contestoUsato: 10, fonti: ["righe"] }, console: { disponibile: true, righe: [{ n: 1, testo: "ok" }], ultima: 1 }, processo: { pid: 5 } });
});
