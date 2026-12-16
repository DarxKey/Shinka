import assert from "node:assert/strict";
import { test } from "node:test";
import { inReteLocale, perIlBrowser, senzaOrigine } from "./anteprima.ts";

test("un rinvio verso lo stesso sito resta nel browser del progetto; verso un altro sito no (ADR 0085)", () => {
  assert.equal(senzaOrigine("http://localhost:5173", "http://localhost:5173"), "/");
  assert.equal(senzaOrigine("http://127.0.0.1:5173/a?b=1", "http://localhost:5173"), "/a?b=1");
  assert.equal(senzaOrigine("http://192.168.1.10:8080/login", "http://192.168.1.10:8080"), "/login");
  assert.equal(senzaOrigine("https://nas.lan:443/x", "https://nas.lan"), "/x");
  assert.equal(senzaOrigine("/relativo", "http://192.168.1.10:8080"), "/relativo");
  assert.equal(senzaOrigine("https://192.168.1.10/login", "http://192.168.1.10"), "https://192.168.1.10/login");
  assert.equal(senzaOrigine("http://localhost:9999/", "http://localhost:5173"), "http://localhost:9999/");
});

test("le intestazioni arrivano come sono, cookie per cookie e con la compressione del sito", () => {
  const grezze = ["Content-Type", "text/html", "Set-Cookie", "a=1", "Set-Cookie", "b=2", "Content-Encoding", "gzip", "Content-Length", "10", "Location", "http://192.168.1.10/x"];
  assert.deepEqual(perIlBrowser(grezze, "http://192.168.1.10"), [
    ["Content-Type", "text/html"],
    ["Set-Cookie", "a=1"],
    ["Set-Cookie", "b=2"],
    ["Content-Encoding", "gzip"],
    ["Location", "/x"],
  ]);
});

test("un certificato fatto in casa si accetta solo per la rete locale", () => {
  for (const locale of ["192.168.1.254", "10.0.0.1", "172.20.1.1", "127.0.0.1", "100.100.1.1", "[::1]", "fd00::1", "nas", "router.lan", "stampante.local", "server.home.arpa"]) {
    assert.equal(inReteLocale(locale), true, locale);
  }
  for (const pubblico of ["8.8.8.8", "172.32.0.1", "example.com", "shinka.esempio.win", "2001:db8::1"]) {
    assert.equal(inReteLocale(pubblico), false, pubblico);
  }
});
