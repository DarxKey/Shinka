import assert from "node:assert/strict";
import { test } from "node:test";
import { eLocale, leggiComandoAnteprima, leggiIndirizzo, origineValida, portaDi, portaPerIlNodo } from "./anteprima.ts";

test("la barra del browser del progetto capisce porte, nomi e indirizzi, e dice perché quando non va (ADR 0085)", () => {
  assert.deepEqual(leggiIndirizzo("5173"), { origine: "http://localhost:5173", percorso: "/" });
  assert.deepEqual(leggiIndirizzo(" localhost:5173/pagina?x=1#su "), { origine: "http://localhost:5173", percorso: "/pagina?x=1#su" });
  assert.deepEqual(leggiIndirizzo("192.168.1.10:8080"), { origine: "http://192.168.1.10:8080", percorso: "/" });
  assert.deepEqual(leggiIndirizzo("HTTPS://NAS.lan:443/admin"), { origine: "https://nas.lan", percorso: "/admin" });
  assert.deepEqual(leggiIndirizzo("http://[::1]:3000"), { origine: "http://[::1]:3000", percorso: "/" });
  for (const sbagliato of ["", "ftp://nas.lan", "file:///etc/passwd", "admin:segreto@192.168.1.1", "due parole", "http://"]) {
    assert.ok("motivo" in leggiIndirizzo(sbagliato), sbagliato);
  }
});

test("un'origine si riconosce intera, e la porta per i nodi di prima è 0 fuori da localhost", () => {
  assert.equal(origineValida("http://192.168.1.10:8080"), true);
  assert.equal(origineValida("http://192.168.1.10:8080/"), false);
  assert.equal(origineValida("http://NAS.lan"), false);
  assert.equal(origineValida("javascript:alert(1)"), false);
  assert.equal(eLocale("http://127.0.0.1:5173"), true);
  assert.equal(eLocale("http://192.168.1.10"), false);
  assert.equal(portaDi("https://nas.lan"), 443);
  assert.equal(portaPerIlNodo("http://localhost:5173"), 5173);
  assert.equal(portaPerIlNodo("https://localhost:5173"), 0);
  assert.equal(portaPerIlNodo("http://192.168.1.10:8080"), 0);
});

test("i comandi per il tramite portano l'origine; senza, valgono come prima per localhost", () => {
  const base = { tipo: "anteprima-richiesta", idRichiesta: "r1", metodo: "GET", percorso: "/", intestazioni: [] };
  assert.deepEqual(leggiComandoAnteprima({ ...base, porta: 5173 }), { ...base, porta: 5173 });
  assert.deepEqual(leggiComandoAnteprima({ ...base, porta: 0, origine: "http://192.168.1.10:8080" }), { ...base, porta: 0, origine: "http://192.168.1.10:8080" });
  assert.equal(leggiComandoAnteprima({ ...base, porta: 0 }), undefined);
  assert.equal(leggiComandoAnteprima({ ...base, porta: 0, origine: "http://192.168.1.10:8080/altro" }), undefined);
  const canale = { tipo: "anteprima-ws-apri", idCanale: "c1", percorso: "/ws", protocolli: [] };
  assert.deepEqual(leggiComandoAnteprima({ ...canale, porta: 0, origine: "https://nas.lan" }), { ...canale, porta: 0, origine: "https://nas.lan" });
});
