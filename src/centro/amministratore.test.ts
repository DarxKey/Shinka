/**
 * Un nodo Windows come amministratore (ADR 0067), con il nodo del banco: il nodo dice com'è, il
 * proprietario lo cambia dalla pagina Ambienti, la Home lo legge nell'elenco degli ambienti.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { StatoAmministratore } from "../protocollo/nodi.ts";
import { allestisci, avviaNodoAccettato, finche, ID_NODO } from "../prove/banco.ts";
import { COOKIE_SESSIONE } from "./centro.ts";
import { azioniDellaHome } from "./strumenti-home.ts";

test("la modalità amministratore: la pagina e la Home la vedono, il proprietario la cambia, un rifiuto sul PC lo dice", { timeout: 30_000 }, async (t) => {
  const banco = await allestisci(t);
  let stato: StatoAmministratore = { attivo: false, elevato: false };
  let confermaDelPc = true;
  const chieste: boolean[] = [];
  const nodo = await avviaNodoAccettato(t, banco, {
    amministratore: {
      stato: () => stato,
      imposta: async (attivo) => {
        chieste.push(attivo);
        if (!confermaDelPc) return { motivo: "Sul PC la conferma di Windows è stata rifiutata, o è scaduta: non è cambiato nulla." };
        stato = { ...stato, attivo };
        return { attivo, riparte: true };
      },
    },
  });
  const cookies = { [COOKIE_SESSIONE]: await banco.entra() };
  const ambiente = () => banco.ambienti.stato().ambienti.find((uno) => uno.id === ID_NODO);
  assert.deepEqual(ambiente()?.amministratore, { attivo: false, elevato: false });
  const azioni = azioniDellaHome({ ambienti: banco.ambienti, lavori: banco.lavori, proposte: banco.proposte, home: () => banco.casa, agisci: banco.agisci });
  const elenco = () => (azioni.elencaAmbienti().content[0] as { text: string }).text;
  assert.match(elenco(), /PC Windows.*come utente normale, senza diritti di amministratore/);

  // Il proprietario la accende: il nodo chiede la conferma sul PC e riparte.
  const acceso = await banco.centro.inject({ method: "POST", url: `/api/ambienti/${ID_NODO}/amministratore`, cookies, payload: { attivo: true } });
  assert.equal(acceso.statusCode, 200, acceso.body);
  assert.deepEqual(acceso.json(), { attivo: true, riparte: true });
  assert.deepEqual(chieste, [true]);
  assert.deepEqual(ambiente()?.amministratore, { attivo: true, elevato: false }, "finché non riparte, il processo è quello di prima");

  // Ripartito come amministratore, il nodo lo dice quando si ripresenta, e la Home lo sa.
  stato = { attivo: true, elevato: true };
  nodo.collegamento.ferma();
  await finche(() => !banco.ambienti.attivo(ID_NODO), "il nodo si ferma");
  nodo.collegamento.avvia();
  await finche(() => ambiente()?.amministratore?.elevato === true, "il nodo torna come amministratore");
  assert.match(elenco(), /PC Windows.*i comandi lì girano come amministratore/);

  // Sul PC il proprietario dice di no: non cambia nulla, e la pagina lo dice.
  confermaDelPc = false;
  const negato = await banco.centro.inject({ method: "POST", url: `/api/ambienti/${ID_NODO}/amministratore`, cookies, payload: { attivo: false } });
  assert.equal(negato.statusCode, 409);
  assert.match((negato.json() as { errore: string }).errore, /conferma di Windows è stata rifiutata/);
  assert.equal(ambiente()?.amministratore?.attivo, true);

  // Senza sessione non si cambia, e l'ambiente del centro non ce l'ha.
  assert.equal((await banco.centro.inject({ method: "POST", url: `/api/ambienti/${ID_NODO}/amministratore`, payload: { attivo: true } })).statusCode, 401);
  assert.match((await banco.centro.inject({ method: "POST", url: "/api/ambienti/centro/amministratore", cookies, payload: { attivo: true } })).body, /non lo sa fare/);
});

test("un nodo che non sa dire la modalità amministratore non la cambia, e la Home non ne parla", { timeout: 30_000 }, async (t) => {
  const banco = await allestisci(t);
  await avviaNodoAccettato(t, banco);
  const cookies = { [COOKIE_SESSIONE]: await banco.entra() };
  const risposta = await banco.centro.inject({ method: "POST", url: `/api/ambienti/${ID_NODO}/amministratore`, cookies, payload: { attivo: true } });
  assert.equal(risposta.statusCode, 409);
  const azioni = azioniDellaHome({ ambienti: banco.ambienti, lavori: banco.lavori, proposte: banco.proposte, home: () => banco.casa, agisci: banco.agisci });
  assert.doesNotMatch((azioni.elencaAmbienti().content[0] as { text: string }).text, /amministratore/);
});
