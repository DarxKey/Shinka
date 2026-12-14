import assert from "node:assert/strict";
import { test } from "node:test";
import { LetturaDelleRighe, leggiLetturaDelModello, misureDaMetriche, ripulisciRiga, RigheDelServer } from "./monitor-modelli.ts";

test("le righe si ripuliscono: niente colori, chiavi o testo di prompt e risposte (ADR 0079)", () => {
  const avvio = "main: server is listening on http://127.0.0.1:8080";
  assert.equal(ripulisciRiga("\u001b[32m" + avvio + "\u001b[0m"), avvio);
  assert.equal(ripulisciRiga('request: {"messages":[{"role":"user","content":"ciao"}]}'), undefined);
  assert.equal(ripulisciRiga("seconda riga di un prompt"), undefined);
  assert.equal(ripulisciRiga(avvio + " con un valore riservato"), undefined);
  assert.equal(ripulisciRiga(avvio, ["8080"]), undefined);
  assert.equal(ripulisciRiga("0.00.347.885 I srv  server_run_i: model loaded"), "srv  server_run_i: model loaded");
  const tempi = "slot print_timing: id  0 | task 0 |        eval time =      96.89 ms /   120 tokens (    0.81 ms per token,  1228.25 tokens per second)";
  const console = new RigheDelServer();
  console.aggiungi("0.00.598.439 I " + tempi + "\n");
  assert.deepEqual(console.dopo(0), [{ n: 1, testo: tempi }]);
  assert.equal(console.lettura.misure.generazioneTokS, 1228.3);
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
});

test("le metriche di llama-server con --metrics, e il buffer delle righe limitato e numerato", () => {
  assert.deepEqual(
    misureDaMetriche("# HELP x\nllamacpp:prompt_tokens_seconds 1234.56\nllamacpp:predicted_tokens_seconds 70.04\nllamacpp:requests_processing 1\nllamacpp:requests_deferred 0\nllamacpp:altro NaN"),
    { promptTokS: 1234.6, generazioneTokS: 70, richiesteInCorso: 1, richiesteInAttesa: 0 },
  );
  const righe = new RigheDelServer();
  righe.aggiungi("main: server is lis", "stdout");
  righe.aggiungi("all slots are idle\n", "stderr");
  righe.aggiungi("tening on http://127.0.0.1:8080\r\n", "stdout");
  assert.deepEqual(righe.dopo(0), [
    { n: 1, testo: "all slots are idle" },
    { n: 2, testo: "main: server is listening on http://127.0.0.1:8080" },
  ]);
  for (let i = 0; i < 500; i += 1) righe.aggiungi("all slots are idle\n");
  assert.equal(righe.ultima, 502);
  assert.equal(righe.dopo(0).length, 150);
  assert.equal(righe.dopo(0).at(-1)?.n, 502);
});

test("una lettura arrivata da un nodo si controlla: campi sbagliati fuori", () => {
  assert.equal(leggiLetturaDelModello({ nome: "qwen", modello: "q", stato: "boh", porta: 1 }), undefined);
  const letta = leggiLetturaDelModello({ nome: "qwen", modello: "q", stato: "pronto", porta: 8080, misure: { contestoUsato: 10, fonti: ["righe", 3] }, console: { disponibile: true, righe: [{ n: 1, testo: "ok" }, { n: "x" }], ultima: 1 }, processo: { pid: 5, cpu: "molto" } });
  assert.deepEqual(letta, { nome: "qwen", modello: "q", stato: "pronto", porta: 8080, misure: { contestoUsato: 10, fonti: ["righe"] }, console: { disponibile: true, righe: [{ n: 1, testo: "ok" }], ultima: 1 }, processo: { pid: 5 } });
});
