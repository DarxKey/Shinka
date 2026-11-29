/**
 * Leggere Reddit (ADR 0069), con il nodo del banco: dalla Home e da un progetto, con lo strumento
 * comune `leggi_reddit`; il centro sceglie il PC, il nodo legge con il suo Chrome a parte.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { EsitoLetturaReddit } from "../protocollo/reddit.ts";
import { allestisci, avviaNodoAccettato, finche, usaStrumento } from "../prove/banco.ts";
import { azioniDellaHome } from "./strumenti-home.ts";

const LINK = "https://www.reddit.com/r/FitGirlRepack/s/SXaqkhBdXP";
const LETTO: EsitoLetturaReddit = {
  esito: "letto",
  url: "https://www.reddit.com/r/FitGirlRepack/comments/1y89gl0/getting_rid_of_unified_memory/",
  titolo: "Getting rid of unified memory",
  comunita: "FitGirlRepack",
  autore: "After_Sweet_7030",
  punti: 318,
  numeroCommenti: 42,
  corpo: "tl;dr riscrivere l'RHI.",
  commenti: [
    { autore: "ComfortableTrue6449", livello: 0, punti: 83, testo: "Approccio migliore." },
    { autore: "Unique_Bill_4918", livello: 1, punti: 18, testo: "SWE qui, sì." },
  ],
  parziale: true,
};

test("dalla Home e da un progetto un thread Reddit si legge nel Chrome a parte del PC", { timeout: 30_000 }, async (t) => {
  const banco = await allestisci(t);
  const chieste: [string, boolean][] = [];
  let risposta: EsitoLetturaReddit = LETTO;
  await avviaNodoAccettato(t, banco, {
    lettoreReddit: {
      preparato: true,
      leggi: async (url, commenti) => {
        chieste.push([url, commenti]);
        return risposta;
      },
    },
  });
  // La Home vede chi legge Reddit nell'elenco degli ambienti.
  const azioni = azioniDellaHome({ ambienti: banco.ambienti, lavori: banco.lavori, proposte: banco.proposte, home: () => banco.casa, agisci: banco.agisci });
  assert.match((azioni.elencaAmbienti().content[0] as { text: string }).text, /PC Windows.*legge Reddit con leggi_reddit/);

  // Dalla Home, con i commenti.
  const dallaHome = await banco.comuniDellaHome("leggi_reddit", { indirizzo: LINK, commenti: true });
  assert.notEqual(dallaHome.errore, true, dallaHome.testo);
  assert.match(dallaHome.testo, /^Link originale: https:\/\/www\.reddit\.com\/r\/FitGirlRepack\/s\/SXaqkhBdXP/);
  assert.match(dallaHome.testo, /# Getting rid of unified memory\nr\/FitGirlRepack · u\/After_Sweet_7030 · 318 punti · 42 commenti/);
  assert.match(dallaHome.testo, /- u\/ComfortableTrue6449 \(83\): Approccio migliore\.\n  - u\/Unique_Bill_4918 \(18\): SWE qui, sì\./);
  assert.match(dallaHome.testo, /Lettura parziale/);
  assert.deepEqual(chieste, [[LINK, true]]);

  // Da un progetto, con lo strumento che la sua conversazione ha ricevuto: senza commenti.
  await banco.lavori.crea("Port", "centro", "Un port.");
  await finche(() => banco.conversazioniLocali.length === 1, "parte la conversazione del progetto");
  const dalProgetto = await usaStrumento(banco.conversazioniLocali[0]!, "leggi_reddit", { indirizzo: LINK });
  assert.equal(dalProgetto.errore, false, dalProgetto.testo);
  assert.match(dalProgetto.testo, /Commenti non chiesti/);
  assert.deepEqual(chieste.at(-1), [LINK, false]);

  // Reddit chiede di entrare: lo strumento lo dice, e chiede di aspettare il proprietario.
  risposta = { esito: "serve-il-proprietario", motivo: "Reddit chiede di entrare." };
  const verifica = await banco.comuniDellaHome("leggi_reddit", { indirizzo: LINK });
  assert.equal(verifica.errore, true);
  assert.match(verifica.testo, /Su «PC Windows»: Reddit chiede di entrare\. Dillo al proprietario e aspetta/);
  // Un thread che l'account non vede è un limite di Reddit, non un guasto.
  risposta = { esito: "non-accessibile", motivo: "Reddit non mostra il thread: «r/x is a private community»." };
  assert.match((await banco.comuniDellaHome("leggi_reddit", { indirizzo: LINK })).testo, /private community.*È un limite di Reddit/);

  // Un link che non è un thread non arriva al PC; un PC che non c'è si dice.
  assert.match((await banco.comuniDellaHome("leggi_reddit", { indirizzo: "https://esempio.it/x" })).testo, /Serve il link https a un thread Reddit/);
  assert.match((await banco.comuniDellaHome("leggi_reddit", { indirizzo: LINK, ambiente: "Unraid" })).testo, /"Unraid" non legge Reddit/);
  assert.equal(chieste.length, 4);
});

test("senza un PC che legga Reddit lo strumento lo dice, e un PC che si scollega a metà pure", { timeout: 30_000 }, async (t) => {
  const banco = await allestisci(t);
  assert.match((await banco.comuniDellaHome("leggi_reddit", { indirizzo: LINK })).testo, /Nessun PC acceso legge Reddit/);
  let sblocca!: () => void;
  const nodo = await avviaNodoAccettato(t, banco, {
    lettoreReddit: { preparato: false, leggi: () => new Promise((fatto) => (sblocca = () => fatto(LETTO))) },
  });
  const lettura = banco.comuniDellaHome("leggi_reddit", { indirizzo: LINK });
  await finche(() => sblocca !== undefined, "la lettura arriva al nodo");
  nodo.collegamento.ferma();
  const esito = await lettura;
  assert.match(esito.testo, /si è scollegato durante la lettura/);
});
