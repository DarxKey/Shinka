/**
 * Le estensioni da una Shinka a un'altra (ADR 0071): una esporta il file, l'altra lo importa e
 * riceve nella Home una scheda per ciascuna; nulla entra senza conferma, e le chiavi non viaggiano.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { EventoConversazione } from "../protocollo/eventi.ts";
import { FORMATO_SCAMBIO, leggiFileDiEstensioni, type FileDiEstensioni } from "../protocollo/scambio-estensioni.ts";
import { allestisci, type Banco } from "../prove/banco.ts";
import { COOKIE_SESSIONE } from "./centro.ts";

const CHIAVE_FINTA = "chiave-FINTA-che-non-deve-viaggiare";

async function chiedi(banco: Banco, url: string, payload: Record<string, unknown>) {
  return banco.centro.inject({ method: "POST", url, cookies: { [COOKIE_SESSIONE]: await banco.entra() }, payload });
}

function schede(banco: Banco): EventoConversazione[] {
  return banco.canale.archiviati.map((e) => e.evento).filter((e) => e.tipo === "estensione-proposta" || e.tipo === "interfaccia-proposta");
}

test("una Shinka esporta le estensioni scelte, l'altra le importa come schede da confermare", { timeout: 30_000 }, async (t) => {
  // Da questa si esporta: un'estensione dei motori, con una chiave nel vault, e una dell'interfaccia.
  const prima = await allestisci(t, { estensioni: { chiavi: async () => ({ valori: { METEO_TOKEN: CHIAVE_FINTA } }) } });
  const proposta = await prima.estensioni!.proponi({ nome: "meteo", descrizione: "Dice che tempo fa.", idAmbiente: "centro", definizione: { tipo: "mcp-locale", comando: "npx", argomenti: ["-y", "meteo-mcp@1.2.0"], variabili: { REGIONE: "veneto" } }, chiavi: ["METEO_TOKEN"] });
  assert.ok("idProposta" in proposta);
  assert.equal((await prima.estensioni!.conferma(proposta.idProposta))?.stato, "accesa");
  const idInterfaccia = prima.interfaccia.proponi(
    { nome: "orologio", descrizione: "Un orologio nella barra.", pagine: [{ id: "ora", titolo: "Ora", posti: [{ posto: "barra-destra", ambito: "ovunque", client: "tutti" }], html: "<p>ora</p>" }], pulsanti: [], api: [], comandi: [], parti: [] },
    prima.canale,
  );
  assert.equal(await prima.interfaccia.conferma(idInterfaccia), true);
  const idMeteo = prima.estensioni!.stato().estensioni[0]!.id;
  const idOrologio = prima.interfaccia.stato().estensioni[0]!.id;

  // Il file: solo le definizioni e i nomi delle chiavi; né il valore della chiave né gli ambienti.
  const esportato = await chiedi(prima, "/api/estensioni/esportazione", { motori: [idMeteo], interfaccia: [idOrologio] });
  assert.equal(esportato.statusCode, 200, esportato.body);
  assert.match(String(esportato.headers["content-disposition"]), /^attachment; filename="shinka-estensioni-\d{4}-\d{2}-\d{2}\.json"$/);
  assert.doesNotMatch(esportato.body, new RegExp(CHIAVE_FINTA));
  assert.doesNotMatch(esportato.body, /"ambienti"|idAmbiente|provata/);
  const file = esportato.json<FileDiEstensioni>();
  assert.equal(file.formato, FORMATO_SCAMBIO);
  assert.deepEqual(file.motori, [{ nome: "meteo", descrizione: "Dice che tempo fa.", definizione: { tipo: "mcp-locale", comando: "npx", argomenti: ["-y", "meteo-mcp@1.2.0"], variabili: { REGIONE: "veneto" } }, chiavi: ["METEO_TOKEN"] }]);
  assert.equal(file.interfaccia[0]?.pagine[0]?.html, "<p>ora</p>");
  // Senza scelte, tutte; con una lista vuota da entrambe le parti, niente da esportare.
  assert.equal((await chiedi(prima, "/api/estensioni/esportazione", {})).json<FileDiEstensioni>().motori.length, 1);
  assert.equal((await chiedi(prima, "/api/estensioni/esportazione", { motori: [], interfaccia: [] })).statusCode, 409);

  // Nell'altra: una scheda per ciascuna nella Home, e nulla nell'elenco finché non si conferma.
  const altra = await allestisci(t, { estensioni: {} });
  const importato = await chiedi(altra, "/api/estensioni/importazione", { file, idAmbiente: "centro" });
  assert.equal(importato.statusCode, 200, importato.body);
  assert.deepEqual(importato.json(), { proposte: ["meteo", "orologio"], saltate: [] });
  const arrivate = schede(altra);
  assert.deepEqual(arrivate.map((e) => [e.tipo, "nome" in e ? e.nome : ""]), [["estensione-proposta", "meteo"], ["interfaccia-proposta", "orologio"]]);
  const meteo = arrivate[0];
  assert.ok(meteo?.tipo === "estensione-proposta");
  assert.deepEqual(meteo.chiavi, ["METEO_TOKEN"]);
  assert.ok(meteo.avvisi.some((avviso) => /scrivila nella pagina Vault/.test(avviso)), "la scheda dice di mettere la chiave nel vault");
  assert.deepEqual(altra.estensioni!.stato().estensioni, []);
  assert.deepEqual(altra.interfaccia.stato().estensioni, []);

  // Importato di nuovo mentre le schede aspettano: quella dei motori lo dice e non si ripete.
  const ancora = (await chiedi(altra, "/api/estensioni/importazione", { file, idAmbiente: "centro" })).json<{ saltate: { nome: string; motivo: string }[] }>();
  assert.match(ancora.saltate[0]?.motivo ?? "", /ha già davanti la scheda/);
});

test("un file che non è di Shinka, rovinato o di un'altra versione non si importa, e lo dice", async (t) => {
  const banco = await allestisci(t, { estensioni: {} });
  for (const [file, motivo] of [
    [{ qualcosa: 1 }, /Non è un file di estensioni di Shinka/],
    [{ formato: FORMATO_SCAMBIO, versione: 2, motori: [], interfaccia: [] }, /versione di Shinka più nuova/],
    [{ formato: FORMATO_SCAMBIO, versione: 1, motori: [], interfaccia: [] }, /non contiene estensioni/],
    [{ formato: FORMATO_SCAMBIO, versione: 1, motori: [{ nome: "x", descrizione: "y", definizione: { tipo: "boh" }, chiavi: [] }], interfaccia: [] }, /l'estensione «x» non si legge/],
  ] as const) {
    const risposta = await chiedi(banco, "/api/estensioni/importazione", { file });
    assert.equal(risposta.statusCode, 400);
    assert.match(risposta.json<{ errore: string }>().errore, motivo);
  }
  assert.deepEqual(schede(banco), []);
  // Un plugin esportato arriva con il commit come riferimento da cui ripartire.
  const plugin = leggiFileDiEstensioni({ formato: FORMATO_SCAMBIO, versione: 1, motori: [{ nome: "p", descrizione: "d", definizione: { tipo: "plugin", repository: "https://esempio.it/p.git", commit: "a".repeat(40) }, chiavi: [] }], interfaccia: [] });
  assert.ok(!("motivo" in plugin) && plugin.motori[0]?.definizione.tipo === "plugin");
});
