import assert from "node:assert/strict";
import { test } from "node:test";
import { definizionePer, disponibilitaPerMotore, leggiVarianti, type ContenutoPlugin, type DefinizioneEstensione } from "./estensioni.ts";

const server: DefinizioneEstensione = { tipo: "mcp-locale", comando: "npx", argomenti: ["ctx"], variabili: {} };
const plugin: DefinizioneEstensione = { tipo: "plugin", repository: "https://esempio.it/ctx", commit: "a".repeat(40) };
const contenuto = (inPiu: Partial<ContenutoPlugin>): ContenutoPlugin => ({ skill: [], comandi: [], agenti: [], agganci: [], server: [], altro: [], ...inPiu });

test("che cosa arriva a ciascun motore: un server a tutti; di un plugin a Codex e Gemini skill e server, e gli hook solo a Claude (ADR 0078)", () => {
  assert.deepEqual(disponibilitaPerMotore({ definizione: server }), {
    claude: { stato: "disponibile", arriva: "server MCP" },
    codex: { stato: "disponibile", arriva: "server MCP" },
    gemini: { stato: "disponibile", arriva: "server MCP" },
  });
  const conHook = disponibilitaPerMotore({ definizione: plugin, contenuto: contenuto({ skill: ["a"], server: ["ctx"], agganci: [{ evento: "PostToolUse", comando: "node hook.mjs" }] }) });
  assert.deepEqual(conHook?.claude, { stato: "disponibile", arriva: "plugin intero" });
  assert.deepEqual(conHook?.codex, { stato: "parziale", arriva: "skill e server MCP del plugin", manca: "hook: solo Claude Code" });
  const soloComandi = disponibilitaPerMotore({ definizione: plugin, contenuto: contenuto({ comandi: ["a"] }) });
  assert.deepEqual(soloComandi?.gemini, { stato: "non-disponibile", arriva: "nulla", manca: "comandi: solo Claude Code" });
  // Con le varianti: il plugin per Claude, il server per gli altri.
  const varianti = { claude: { definizione: plugin, contenuto: contenuto({ agganci: [{ evento: "x", comando: "y" }] }) } };
  const unita = disponibilitaPerMotore({ definizione: server, varianti });
  assert.deepEqual([unita?.claude.arriva, unita?.codex.arriva], ["plugin intero (variante sua)", "server MCP"]);
  assert.equal(definizionePer({ definizione: server, varianti }, "claude"), plugin);
  assert.equal(definizionePer({ definizione: server, varianti }, "gemini"), server);
  assert.equal(disponibilitaPerMotore({ definizione: { tipo: "modello-locale", comando: "x", argomenti: [], variabili: {}, porta: 9000, modello: "m", contesto: 4096, uscita: 1024, impegni: ["medium"] } }), undefined);
});

test("le varianti arrivate da fuori: solo motori conosciuti e definizioni ben fatte, mai modelli locali", () => {
  assert.deepEqual(leggiVarianti({ codex: server, mistral: server, gemini: { tipo: "rotto" } }), { codex: server });
  assert.equal(leggiVarianti({ codex: { tipo: "modello-locale", comando: "x", argomenti: [], variabili: {}, porta: 9000, modello: "m", contesto: 4096, uscita: 1024, impegni: ["medium"] } }), undefined);
});
