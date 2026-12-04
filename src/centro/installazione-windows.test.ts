/**
 * Shinka intera su un PC Windows (ADR 0070): la disposizione di gateway e nodo dalla versione del
 * centro, il nodo già accettato, gli script di avvio. Con un centro vero del banco, il nodo così
 * preparato entra senza chiedere il consenso.
 */

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { improntaDelSegreto } from "../protocollo/codice.ts";
import { allestisci, avviaNodo, finche } from "../prove/banco.ts";
import { RegistroAmbienti } from "./ambienti.ts";
import { preparaIdentitaPerINodi } from "./identita-per-i-nodi.ts";
import { cartelleDi, disponi, FILE_SCELTE, scriptDiAvvio, scriptDelNodo, type ScelteWindows } from "./installazione-windows.ts";

function cartella(t: TestContext, nome: string): string {
  const fatta = mkdtempSync(join(tmpdir(), `shinka-${nome}-`));
  t.after(() => rmSync(fatta, { recursive: true, force: true }));
  return fatta;
}

/** Una versione del centro finta, con ciò che gateway e nodo prendono da lei. */
function versioneFinta(t: TestContext): string {
  const base = cartella(t, "versione");
  const scrivi = (percorso: string, testo: string) => {
    mkdirSync(dirname(join(base, percorso)), { recursive: true });
    writeFileSync(join(base, percorso), testo);
  };
  scrivi("package.json", "{}");
  scrivi("package-lock.json", "{}");
  scrivi("tsconfig.json", "{}");
  scrivi("versione.json", JSON.stringify({ versione: "0123456789abcdef0123456789abcdef01234567" }));
  scrivi("src/nodo/avvio.ts", "// il nodo");
  scrivi("src/gateway/avvio.ts", "// il gateway");
  scrivi("src/gateway/pagina/vault.js", "// la pagina del vault");
  scrivi("src/protocollo/vault.ts", "// il protocollo");
  scrivi("src/guardiano/avvio.ts", "// il guardiano del centro");
  scrivi("src/guardiano/avvio-gateway.ts", "// il guardiano del gateway");
  scrivi("src/guardiano/avvio-nodo.ts", "// il guardiano del nodo");
  scrivi("src/guardiano/icona-windows.ps1", "# l'icona");
  scrivi("src/guardiano/guardiano.test.ts", "// una prova");
  scrivi("web/dist/index.html", "<!doctype html>");
  return base;
}

const NODE = "C:\\Program Files\\nodejs\\node.exe";

test("dispone gateway e nodo alla versione del centro, accoglie il nodo e scrive le scelte; rilanciata tiene ciò che c'è", async (t) => {
  const base = cartella(t, "windows");
  const installata = versioneFinta(t);
  const c = cartelleDi(base);
  const esito = await disponi(base, installata, { porta: 7860, server: "192.168.1.30" }, "PC-UFFICIO", NODE, Date.parse("2026-12-04T10:00:00Z"));

  for (const file of ["gateway/shinka/versione.json", "gateway/shinka/src/gateway/avvio.ts", "gateway/guardiano/avvio-gateway.ts", "gateway/dati/gettone.txt", "nodo/guardiano/avvio-nodo.ts", "nodo/guardiano/icona-windows.ps1", "nodo/shinka/src/nodo/avvio.ts", "nodo/shinka/versione.json", "nodo/avvia-nodo.ps1", "avvia-shinka.ps1", FILE_SCELTE, "Progetti"]) {
    assert.ok(existsSync(join(base, file)), file);
  }
  assert.equal(existsSync(join(base, "gateway/guardiano/guardiano.test.ts")), false, "senza prove");
  assert.equal(existsSync(join(base, "nodo/shinka/web")), false, "il nodo non ha l'interfaccia");
  assert.deepEqual(esito.dipendenze.map((d) => [d.cartella, d.argomenti.slice(0, 3)]), [
    [join(base, "gateway", "shinka"), ["ci", "--omit=dev", "--ignore-scripts"]],
    [join(base, "nodo", "shinka"), ["ci", "--omit=dev", "--no-audit"]],
  ]);
  assert.equal(readFileSync(join(base, "gateway/dati/gettone.txt"), "utf8").trim(), esito.scelte.gettone);
  assert.match(esito.scelte.gettone, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual({ ...esito.scelte, gettone: "x" }, { porta: 7860, ascolto: "0.0.0.0", server: "192.168.1.30", nome: "PC-UFFICIO", originale: "https://github.com/DarxKey/Shinka.git", gettone: "x", node: NODE });

  // Il nodo riconosce il centro dal certificato che il centro userà, e il centro conosce già il nodo.
  const nodo = JSON.parse(readFileSync(join(c.datiNodo, "nodo.json"), "utf8")) as Record<string, unknown>;
  const identita = JSON.parse(readFileSync(join(c.datiNodo, "identita.json"), "utf8")) as { idNodo: string; segreto: string };
  assert.deepEqual(nodo, { centro: "http://127.0.0.1:7860", nome: "PC-UFFICIO", descrizione: "Questo PC Windows", progetti: c.progetti, improntaDelCentro: preparaIdentitaPerINodi(join(c.datiCentro, "collegamento-nodi")).impronta });
  const registrati = JSON.parse(readFileSync(join(c.datiCentro, "ambienti.json"), "utf8")) as Record<string, unknown>[];
  assert.deepEqual(registrati, [{ id: identita.idNodo, nome: "PC-UFFICIO", descrizione: "Questo PC Windows", sistema: "Windows", radiceProgetti: c.progetti, improntaSegreto: improntaDelSegreto(identita.segreto), registratoIl: "2026-12-04T10:00:00.000Z", indirizzoDelCentro: "http://127.0.0.1:7860" }]);
  const registro = await RegistroAmbienti.apri(join(c.datiCentro, "ambienti.json"), { nome: "PC-UFFICIO (Home)", descrizione: "", sistema: "Windows", radiceProgetti: "" });
  assert.deepEqual(registro.stato().ambienti.map((a) => [a.nome, a.attivo]), [["PC-UFFICIO (Home)", true], ["PC-UFFICIO", false]]);

  // Rilanciata: stessa identità, stesso gettone, niente da reinstallare, una voce sola tra i nodi.
  const ancora = await disponi(base, installata, {}, "ALTRO-NOME", NODE);
  assert.equal(ancora.idNodo, esito.idNodo);
  assert.equal(ancora.scelte.gettone, esito.scelte.gettone);
  assert.equal(ancora.scelte.porta, 7860);
  assert.equal(ancora.scelte.nome, "PC-UFFICIO");
  assert.deepEqual(ancora.dipendenze, []);
  assert.equal((JSON.parse(readFileSync(join(c.datiCentro, "ambienti.json"), "utf8")) as unknown[]).length, 1);
});

test("una cartella con un nodo collegato a un'altra Shinka non si tocca", async (t) => {
  const base = cartella(t, "windows");
  mkdirSync(cartelleDi(base).datiNodo, { recursive: true });
  writeFileSync(join(cartelleDi(base).datiNodo, "nodo.json"), JSON.stringify({ centro: "http://10.0.0.9:7850" }));
  await assert.rejects(disponi(base, versioneFinta(t), {}, "PC", NODE), /c'è già un nodo collegato a un'altra Shinka \(http:\/\/10\.0\.0\.9:7850\)/);
  assert.equal(existsSync(join(base, "gateway")), false);
});

test("lo script di avvio dà a gateway e centro solo le loro variabili, tra apici", () => {
  const scelte: ScelteWindows = { porta: 7850, ascolto: "0.0.0.0", server: "192.168.1.30", nome: "PC di Dario's", originale: "https://github.com/DarxKey/Shinka.git", gettone: "g", node: NODE };
  const script = scriptDiAvvio(scelte);
  const [, gateway = "", centro = ""] = script.split(/\$guardiano = /);
  assert.match(gateway, /SHINKA_GATEWAY_PORTA = '7851'/);
  assert.match(gateway, /SHINKA_GATEWAY_PAGINA = 'http:\/\/localhost:7851,http:\/\/192\.168\.1\.30:7851'/);
  assert.doesNotMatch(gateway, /SHINKA_GATEWAY_GETTONE|SHINKA_REPOSITORY/);
  assert.match(gateway, /Remove-Item Env:SHINKA_GATEWAY_DATI/);
  assert.match(centro, /SHINKA_GATEWAY = 'http:\/\/127\.0\.0\.1:7851'/);
  assert.match(centro, /SHINKA_GATEWAY_GETTONE = \$gettone/);
  assert.match(centro, /SHINKA_PORTA_ANTEPRIMA = '7852'/);
  assert.match(centro, /SHINKA_AMBIENTE_NOME = 'PC di Dario''s \(Home\)'/);
  assert.match(centro, /SHINKA_REPOSITORY = \(Join-Path \$base 'centro\\repository\.git'\)/);
  assert.match(script, /\$node = 'C:\\Program Files\\nodejs\\node\.exe'/);
  assert.match(scriptDelNodo(NODE), /'\/d \/c ""' \+ 'C:\\Program Files\\nodejs\\node\.exe' \+ '" "' \+ \$guardiano/);
});

test("con un centro vero il nodo preparato dall'installazione entra subito, senza aspettare il consenso", { timeout: 30_000 }, async (t) => {
  const base = cartella(t, "windows");
  const c = cartelleDi(base);
  await disponi(base, versioneFinta(t), {}, "PC-UFFICIO", NODE);
  const identita = JSON.parse(readFileSync(join(c.datiNodo, "identita.json"), "utf8")) as { idNodo: string; segreto: string };
  const nodo = JSON.parse(readFileSync(join(c.datiNodo, "nodo.json"), "utf8")) as { improntaDelCentro: string };
  // Il centro del banco usa la cartella dei dati del centro dell'installazione.
  const banco = await allestisci(t, { cartella: c.datiCentro });
  const avviato = await avviaNodo(t, banco, { collegamento: { identita, impronta: nodo.improntaDelCentro } });
  await finche(() => avviato.stati.some((stato) => stato.stato === "attivo"), "il nodo è accolto");
  assert.ok(!avviato.stati.some((stato) => stato.stato === "in-attesa"), "senza passare dalla richiesta");
  assert.equal(banco.ambienti.stato().ambienti.find((a) => a.id === identita.idNodo)?.attivo, true);
  assert.equal(banco.ambienti.stato().ambienti.find((a) => a.id === identita.idNodo)?.cifrato, true);
});
