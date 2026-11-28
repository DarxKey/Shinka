import assert from "node:assert/strict";
import { test } from "node:test";
import { istruzioniHome } from "./istruzioni-home.ts";

test("la Home cerca i posti sul web e prova Overpass una volta sola, con un tempo massimo breve", () => {
  const istruzioni = istruzioniHome(new Date("2026-11-16T10:00:00Z"));
  assert.match(istruzioni, /## Cercare sul web/);
  assert.match(istruzioni, /Per trovare posti vicini al proprietario parti da WebSearch/);
  assert.match(istruzioni, /un tentativo solo e un tempo massimo di 20 secondi \(`curl -m 20`\), senza riprovare su altri server/);
  // Le regole che valgono sempre restano in fondo.
  assert.ok(istruzioni.indexOf("## Cercare sul web") < istruzioni.indexOf("## Sempre"));
});

test("per Reddit la Home propone Chrome dopo un blocco e lo usa subito se chiesto", () => {
  const istruzioni = istruzioniHome(new Date("2026-11-28T10:00:00Z"));
  assert.match(istruzioni, /Se il proprietario chiede Chrome, passa direttamente a `leggi_reddit_in_chrome`/);
  assert.match(istruzioni, /mostrano solo un blocco, proponi al proprietario di leggerlo nel suo Chrome e aspetta la risposta/);
  assert.match(istruzioni, /Se più PC indicano «lettura Reddit disponibile».*usa la domanda a scelta multipla/);
  assert.match(istruzioni, /riporta il link originale e indica se i commenti letti sono parziali/);
});
