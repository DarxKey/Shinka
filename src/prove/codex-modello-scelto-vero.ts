/**
 * Una prova sull'app-server vero di Codex, con l'accesso ChatGPT di questo ambiente: il modello
 * scelto nel menu (per esempio gpt-6.3-astra) è quello che risponde davvero, anche in una
 * conversazione ripresa. Lo dice il file della sessione di Codex, che scrive il modello di ogni turno.
 *
 *   SHINKA_PROVA_MODELLO=gpt-6.3-astra node src/prove/codex-modello-scelto-vero.ts
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { ConversazioneCodex } from "../nodo/codex/conversazione-codex.ts";
import type { EventoConversazione } from "../protocollo/eventi.ts";

const modello = process.env.SHINKA_PROVA_MODELLO ?? "gpt-6.3-astra";
const cartella = mkdtempSync(join(tmpdir(), "shinka-codex-modello-"));
const eventi: EventoConversazione[] = [];
let idSessione = "";
const apri = () =>
  new ConversazioneCodex({
    cartella,
    istruzioni: "claude-code",
    istruzioniAggiunte: "Rispondi in italiano, con una parola sola.",
    strumenti: "claude-code",
    strumentiSenzaRichiesta: [],
    impostazioni: { permessi: "chiedi", modello, impegno: "low" },
    ...(idSessione === "" ? {} : { idSessione }),
    alEvento: (evento) => eventi.push(evento),
    alIdSessione: (id) => (idSessione = id),
  });
const conclusi = () => eventi.filter((evento) => evento.tipo === "turno-concluso").length;
const attendi = async (quanti: number) => {
  for (const fine = Date.now() + 240_000; conclusi() < quanti && Date.now() < fine; ) await new Promise((fatto) => setTimeout(fatto, 300));
};
const ultimo = () => eventi.filter((evento) => evento.tipo === "turno-concluso").at(-1);
const risposta = () => eventi.flatMap((evento) => (evento.tipo === "testo-concluso" ? [evento.testo] : [])).at(-1) ?? "";
/** I modelli dei turni, come li ha scritti Codex nel file della sessione. */
const modelliNelFile = (): string[] => {
  const file = execFileSync("grep", ["-rl", idSessione, join(homedir(), ".codex", "sessions")], { encoding: "utf8" }).trim().split("\n")[0] ?? "";
  return readFileSync(file, "utf8")
    .split("\n")
    .flatMap((riga) => {
      try {
        const voce = JSON.parse(riga) as { type?: string; payload?: { model?: unknown } };
        return voce.type === "turn_context" && typeof voce.payload?.model === "string" ? [voce.payload.model] : [];
      } catch {
        return [];
      }
    });
};

let conversazione = apri();
const elenco = eventi;
conversazione.invia("Di che colore è il cielo sereno?");
await attendi(1);
const modelli = elenco.find((evento) => evento.tipo === "stato" && evento.stato.modelli !== undefined);
console.log("nel menu:", modelli?.tipo === "stato" ? modelli.stato.modelli?.some((voce) => voce.valore === modello) : "?");
console.log("turno 1:", JSON.stringify(ultimo()), "|", risposta());
conversazione.chiudi();

conversazione = apri();
conversazione.invia("E di che colore è l'erba?");
await attendi(2);
console.log("turno 2 (ripresa):", JSON.stringify(ultimo()), "|", risposta());
conversazione.chiudi();
const usati = modelliNelFile();
console.log("modelli nel file della sessione:", usati.join(", "));
console.log(usati.length >= 2 && usati.every((usato) => usato === modello) && eventi.filter((evento) => evento.tipo === "turno-concluso" && evento.riuscito).length === 2 ? "RIUSCITA" : "NON RIUSCITA");
process.exit(0);
