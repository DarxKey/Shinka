import assert from "node:assert/strict";
import { test } from "node:test";
import { leggiEsitoReddit, linkReddit, suReddit, threadInParole } from "./reddit.ts";

test("i link dei thread Reddit, anche di condivisione; il resto no", () => {
  for (const buono of [
    "https://www.reddit.com/r/FitGirlRepack/s/SXaqkhBdXP",
    "https://www.reddit.com/r/pcgaming/comments/1y89gl0/titolo/",
    "https://old.reddit.com/r/pcgaming/comments/1y89gl0/",
    "https://redd.it/1y89gl0",
  ]) assert.ok(linkReddit(buono), buono);
  for (const cattivo of ["http://www.reddit.com/r/a/comments/x/", "https://reddit.com.esempio.it/r/a/comments/x/", "https://www.reddit.com/r/pcgaming/", "https://io:x@www.reddit.com/r/a/comments/x/", "non un link"]) {
    assert.equal(linkReddit(cattivo), undefined, cattivo);
  }
  assert.equal(suReddit("https://www.reddit.com/login/"), true);
  assert.equal(suReddit("https://esempio.it/"), false);
});

test("l'esito del nodo si controlla campo per campo", () => {
  assert.deepEqual(leggiEsitoReddit({ esito: "guasto", motivo: "x" }), { esito: "guasto", motivo: "x" });
  assert.equal(leggiEsitoReddit({ esito: "letto", url: "u", titolo: "t" }), undefined);
  const letto = leggiEsitoReddit({ esito: "letto", url: "u", titolo: "t", corpo: "c", commenti: [{ autore: "a", livello: 1.4, testo: "x", punti: 3 }, { autore: 5 }], parziale: true, numeroCommenti: 2, extra: 1 });
  assert.deepEqual(letto, { esito: "letto", url: "u", titolo: "t", corpo: "c", commenti: [{ autore: "a", livello: 1, testo: "x", punti: 3 }], parziale: true, numeroCommenti: 2 });
});

test("il thread in parole: link originale, post, commenti rientrati, lettura parziale", () => {
  const testo = threadInParole("https://redd.it/abc", "PC Windows", {
    esito: "letto",
    url: "https://www.reddit.com/r/x/comments/abc/t/",
    titolo: "Titolo",
    comunita: "x",
    autore: "io",
    punti: 10,
    numeroCommenti: 3,
    corpo: "Il post.",
    commenti: [{ autore: "a", livello: 0, punti: 5, testo: "primo\nsu due righe" }, { autore: "b", livello: 1, testo: "risposta" }],
    parziale: true,
  }, true);
  assert.match(testo, /^Link originale: https:\/\/redd\.it\/abc\nLetto nel Chrome di Shinka su «PC Windows»/);
  assert.match(testo, /# Titolo\nr\/x · u\/io · 10 punti · 3 commenti/);
  assert.match(testo, /## Commenti: letti 2 di 3\n- u\/a \(5\): primo su due righe\n  - u\/b: risposta/);
  assert.match(testo, /Lettura parziale/);
  const senza = threadInParole("https://redd.it/abc", "PC", { esito: "letto", url: "u", titolo: "T", corpo: "", commenti: [], parziale: false, numeroCommenti: 4 }, false);
  assert.match(senza, /\(il post non ha testo\)/);
  assert.match(senza, /Commenti non chiesti/);
  assert.doesNotMatch(senza, /parziale/);
});
