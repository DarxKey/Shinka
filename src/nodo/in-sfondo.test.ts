import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { ComandiInSfondo, IN_SFONDO_MASSIMI, messaggioDiFine, type ComandoInSfondo } from "./in-sfondo.ts";

const node = (programma: string): string => `"${process.execPath}" -e "${programma}"`;

async function finche(condizione: () => boolean, che: string): Promise<void> {
  for (const fine = Date.now() + 10_000; Date.now() < fine; ) {
    if (condizione()) return;
    await new Promise((fatto) => setTimeout(fatto, 20));
  }
  throw new Error(`non è successo in tempo: ${che}`);
}

test("un comando in sfondo torna subito, si legge mentre gira, e alla fine avvisa con codice e ultime righe", async () => {
  const finiti: ComandoInSfondo[] = [];
  const comandi = new ComandiInSfondo(tmpdir(), (voce) => finiti.push(voce));
  const avviato = comandi.avvia(node("console.log('a meta'); setTimeout(() => { console.error('guasto'); process.exit(3); }, 300)"), "Scarica");
  assert.ok("id" in avviato);
  assert.equal(avviato.finito, undefined);
  await finche(() => comandi.trova(avviato.id)?.coda.includes("a meta") === true, "l'uscita si legge mentre gira");
  await finche(() => finiti.length === 1, "la fine è avvisata");
  assert.equal(finiti[0]?.finito?.codice, 3);
  const messaggio = messaggioDiFine(finiti[0]!);
  assert.match(messaggio, /^\[Shinka\] Il comando in sfondo s1 \(«Scarica»\) è finito con codice di uscita 3 dopo \d+ secondi\./);
  assert.match(messaggio, /a meta\s+guasto$/);
  // Finito, si trova ancora per chi ne chiede l'uscita.
  assert.equal(comandi.trova("s1")?.finito?.fermato, false);
});

test("un comando fermato non avvisa; chiudendo si fermano tutti; oltre il massimo non ne partono", async () => {
  const finiti: ComandoInSfondo[] = [];
  const comandi = new ComandiInSfondo(tmpdir(), (voce) => finiti.push(voce));
  const lungo = node("setTimeout(() => {}, 60000)");
  const primo = comandi.avvia(lungo, "");
  assert.ok("id" in primo);
  // Senza descrizione vale il comando.
  assert.equal(primo.descrizione, lungo.slice(0, 80));
  for (let quanti = 1; quanti < IN_SFONDO_MASSIMI; quanti++) assert.ok("id" in comandi.avvia(lungo, "altro"));
  assert.match(JSON.stringify(comandi.avvia(lungo, "troppo")), /Ci sono già/);
  assert.equal(comandi.ferma(primo.id), true);
  await finche(() => comandi.trova(primo.id)?.finito !== undefined, "il comando fermato finisce");
  assert.equal(comandi.trova(primo.id)?.finito?.fermato, true);
  assert.equal(comandi.ferma(primo.id), false);
  comandi.fermaTutti();
  await finche(() => comandi.elenco().every((voce) => voce.finito !== undefined), "si fermano tutti");
  assert.equal(finiti.length, 0);
});
