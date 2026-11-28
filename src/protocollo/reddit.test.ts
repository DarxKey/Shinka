import assert from "node:assert/strict";
import { test } from "node:test";
import { ambitoLetturaReddit, idLetturaReddit, improntaLinkReddit, linkReddit } from "./reddit.ts";

test("la lettura è legata al link esatto del thread, anche per i link di condivisione", () => {
  for (const indirizzo of [
    "https://www.reddit.com/r/esempio/comments/abc123/titolo/",
    "https://old.reddit.com/comments/abc123/",
    "https://www.reddit.com/r/esempio/s/abc123",
    "https://redd.it/abc123",
  ]) {
    const url = linkReddit(indirizzo);
    assert.ok(url, indirizzo);
    const id = idLetturaReddit("a1", url, true);
    assert.deepEqual(ambitoLetturaReddit(id), { impronta: improntaLinkReddit(url), commenti: true });
    assert.ok(!id.includes(indirizzo));
  }
  for (const indirizzo of [
    "http://reddit.com/r/esempio/comments/abc123/",
    "https://reddit.com.example/r/esempio/comments/abc123/",
    "https://reddit.com@evil.example/comments/abc123/",
    "https://persona@reddit.com/comments/abc123/",
    "https://www.reddit.com:8443/comments/abc123/",
    "https://www.reddit.com/r/esempio/",
    "https://redd.it/abc123/login",
  ]) {
    assert.equal(linkReddit(indirizzo), undefined, indirizzo);
  }
  assert.equal(ambitoLetturaReddit("browser-del-pc~a1"), undefined);
});
