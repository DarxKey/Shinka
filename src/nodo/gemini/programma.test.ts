import assert from "node:assert/strict";
import { test } from "node:test";
import { leggiManifesto, piattaformaDelManifesto, programmaDiGemini } from "./programma.ts";
import { azioneDi, comandiDiGemini } from "./traduzione.ts";

test("la piattaforma come la chiama il manifesto di Google, e solo manifesti con un indirizzo di Google e un'impronta", () => {
  assert.equal(piattaformaDelManifesto("linux", "x64"), "linux_amd64");
  assert.equal(piattaformaDelManifesto("win32", "x64"), "windows_amd64");
  assert.equal(piattaformaDelManifesto("linux", "ia32"), undefined);
  const impronta = "a".repeat(128);
  assert.deepEqual(leggiManifesto({ version: "1.5", url: "https://storage.googleapis.com/x/cli.tar.gz", sha512: impronta }), { version: "1.5", url: "https://storage.googleapis.com/x/cli.tar.gz", sha512: impronta });
  assert.equal(leggiManifesto({ version: "1.5", url: "https://altrove.example/cli.tar.gz", sha512: impronta }), undefined);
  assert.equal(leggiManifesto({ version: "1.5", url: "https://storage.googleapis.com/x", sha512: "corta" }), undefined);
  assert.equal(programmaDiGemini({ SHINKA_ANTIGRAVITY: "/dove/agy" }), "/dove/agy");
  assert.equal(programmaDiGemini({ SHINKA_ANTIGRAVITY_CARTELLA: "/non/esiste" }), undefined);
});

test("le azioni di Antigravity prendono i nomi che l'interfaccia conosce", () => {
  assert.deepEqual(azioneDi({ name: "run_command", kind: "execute", rawInput: { CommandLine: "ls", toolSummary: "x" } }, []), { strumento: "Bash", ingresso: { command: "ls" } });
  assert.deepEqual(azioneDi({ name: "write_file", kind: "edit", rawInput: { Path: "/p/a.txt" } }, []), { strumento: "Write", ingresso: { file_path: "/p/a.txt" } });
  assert.deepEqual(azioneDi({ name: "read_file", kind: "read", rawInput: { Path: "/p/a.txt" } }, []), { strumento: "Read", ingresso: { file_path: "/p/a.txt" } });
  // Lo spazio più lungo vince: «mcp_shinka_x» non è dello spazio «shin».
  assert.deepEqual(azioneDi({ name: "mcp_shinka_ricorda", kind: "other", rawInput: { testo: "a", toolSummary: "x" } }, ["shin", "shinka"]), { strumento: "mcp__shinka__ricorda", ingresso: { testo: "a" } });
  assert.deepEqual(comandiDiGemini([{ name: "compact", description: "Compatta" }, { name: "con spazi" }]), [{ nome: "compact", descrizione: "Compatta" }]);
});
