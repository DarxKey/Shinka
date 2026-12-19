import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { istruzioniDeiNomi } from "./nomi-degli-strumenti.ts";
import { cartellaDelleSkill } from "./skill-agenti.ts";

function plugin(base: string, nome: string, skill: Record<string, string>): string {
  const cartella = join(base, nome);
  for (const [chi, testo] of Object.entries(skill)) {
    mkdirSync(join(cartella, "skills", chi, "script"), { recursive: true });
    writeFileSync(join(cartella, "skills", chi, "SKILL.md"), testo);
    writeFileSync(join(cartella, "skills", chi, "script", "aiuto.sh"), "echo aiuto");
  }
  return cartella;
}

test("le skill di Shinka e dei plugin finiscono copiate in una cartella .agents/skills; a parità di nome vale la prima (ADR 0077)", async (t) => {
  const base = mkdtempSync(join(tmpdir(), "shinka-plugin-"));
  const shinka = plugin(base, "shinka", { "backup-foto": "Di Shinka." });
  const altro = plugin(base, "altro", { "backup-foto": "Del plugin.", tdd: "Prima i test." });
  mkdirSync(join(altro, "skills", "senza-file"), { recursive: true });
  const cartella = await cartellaDelleSkill([shinka, altro, join(base, "non-esiste")]);
  assert.ok(cartella !== undefined);
  t.after(() => cartella.chiudi());
  assert.deepEqual(cartella.nomi, ["backup-foto", "tdd"]);
  const skill = join(cartella.radice, ".agents", "skills");
  assert.equal(readFileSync(join(skill, "backup-foto", "SKILL.md"), "utf8"), "Di Shinka.");
  assert.ok(existsSync(join(skill, "tdd", "script", "aiuto.sh")));
  // Una copia: cambiarla non tocca la skill vera.
  writeFileSync(join(skill, "tdd", "SKILL.md"), "Cambiata.");
  assert.equal(readFileSync(join(altro, "skills", "tdd", "SKILL.md"), "utf8"), "Prima i test.");
  await cartella.chiudi();
  assert.equal(existsSync(cartella.radice), false);
  assert.equal(await cartellaDelleSkill([join(base, "non-esiste")]), undefined);
});

test("la tabella dei nomi degli strumenti c'è per Gemini e Codex, non per Claude", () => {
  assert.match(istruzioniDeiNomi("gemini") ?? "", /- AskUserQuestion → ask_question/);
  assert.match(istruzioniDeiNomi("codex") ?? "", /- AskUserQuestion → request_user_input, che aspetta la risposta.*request_user_input_async/);
  assert.equal(istruzioniDeiNomi("claude"), undefined);
});
