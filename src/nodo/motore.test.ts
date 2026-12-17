import assert from "node:assert/strict";
import { test } from "node:test";
import type { EventoConversazione, PortaConversazione, ScambioDellaStoria } from "../protocollo/eventi.ts";
import type { ImpostazioniConversazione, ModelloDisponibile, Motore } from "../protocollo/impostazioni.ts";
import { leggiSessioni } from "../protocollo/sessioni.ts";
import type { ConfigurazioneConversazione } from "./conversazione.ts";
import { apriConversazione, notaDelPassaggio } from "./motore.ts";
import { ModelliDeiMotori, type SondaDeiModelli } from "./sonde-motori.ts";

/** Una conversazione finta di un motore: ricorda ciò che riceve. */
class Finta implements PortaConversazione {
  readonly motore: Motore;
  readonly cfg: ConfigurazioneConversazione;
  readonly ricevuti: string[] = [];
  storiaFinta: ScambioDellaStoria[] = [];
  chiusa = false;
  constructor(motore: Motore, cfg: ConfigurazioneConversazione) {
    this.motore = motore;
    this.cfg = cfg;
  }
  preparata = 0;
  prepara(): void {
    this.preparata += 1;
  }
  invia(testo: string): void {
    this.ricevuti.push(`invia:${testo}`);
  }
  annota(testo: string): void {
    this.ricevuti.push(`annota:${testo.split("\n")[0]}`);
  }
  istruisci(testo: string): void {
    this.ricevuti.push(`istruisci:${testo}`);
  }
  imposta(impostazioni: ImpostazioniConversazione): void {
    this.ricevuti.push(`imposta:${impostazioni.modello ?? ""}`);
  }
  decidiPermesso(): boolean {
    return false;
  }
  async interrompi(): Promise<void> {
    this.ricevuti.push("interrompi");
  }
  mancanti = false;
  estensioniDaRiprovare(): boolean {
    return this.mancanti;
  }
  ricaricaEstensioni(): void {
    this.ricevuti.push("riparte");
    this.mancanti = false;
  }
  chiudi(): void {
    this.chiusa = true;
  }
  async storia(): Promise<ScambioDellaStoria[]> {
    // Come quella vera, la storia si legge dopo: chi prepara il test fa in tempo a riempirla.
    await null;
    return this.storiaFinta;
  }
}

function prepara(
  impostazioni: ImpostazioniConversazione,
  idSessione?: string,
  predefinito: Motore = "claude",
  altro: { sonda?: SondaDeiModelli; locali?: ModelloDisponibile[] } = {},
) {
  const aperte: Finta[] = [];
  const eventi: EventoConversazione[] = [];
  const sessioni: string[] = [];
  const sondati: Motore[] = [];
  const modelli = new ModelliDeiMotori(async (motore) => {
    sondati.push(motore);
    if (altro.sonda !== undefined) return altro.sonda(motore);
    return motore === "codex" ? [{ valore: "gpt-5.5", nome: "GPT-5.5", descrizione: "" }] : undefined;
  });
  const locali = altro.locali;
  const porta = apriConversazione(
    {
      cartella: "/tmp/x",
      istruzioni: "claude-code",
      strumenti: "claude-code",
      strumentiSenzaRichiesta: [],
      impostazioni,
      ...(idSessione === undefined ? {} : { idSessione }),
      alEvento: (evento) => eventi.push(evento),
      alIdSessione: (id) => sessioni.push(id),
      ...(locali === undefined ? {} : { modelliLocali: { modelli: () => locali } as unknown as NonNullable<ConfigurazioneConversazione["modelliLocali"]> }),
    },
    {
      predefinito,
      modelli,
      attesaInterruzioneMs: 30,
      apri: (cfg, motore) => {
        const finta = new Finta(motore, cfg);
        aperte.push(finta);
        return finta;
      },
    },
  );
  return { porta, aperte, eventi, sessioni, sondati, modelli };
}

const attesa = () => new Promise((risolvi) => setImmediate(risolvi));

test("senza scelta lavora il motore predefinito, con la sua sessione", () => {
  const { porta, aperte, sessioni } = prepara({ permessi: "chiedi" }, "s-1", "claude");
  assert.equal(aperte[0]?.motore, "claude");
  assert.equal(aperte[0]?.cfg.idSessione, "s-1");
  porta.invia("ciao");
  assert.deepEqual(aperte[0]?.ricevuti, ["invia:ciao"]);
  // La sessione di Claude resta un identificativo semplice.
  aperte[0]?.cfg.alIdSessione("s-2");
  assert.deepEqual(sessioni, ["s-2"]);
});

test("cambiare motore passa al nuovo gli ultimi scambi, e ognuno tiene la sua sessione", async () => {
  const { porta, aperte, eventi, sessioni } = prepara({ permessi: "chiedi" }, "s-1");
  const claude = aperte[0]!;
  claude.storiaFinta = [
    { chi: "proprietario", testo: "Ricordati la parola mela." },
    { chi: "motore", testo: "Ricordata." },
  ];
  porta.imposta({ motore: "codex", permessi: "chiedi" });
  const codex = aperte[1]!;
  assert.equal(codex.motore, "codex");
  assert.equal(codex.cfg.idSessione, undefined);
  assert.ok(eventi.some((evento) => evento.tipo === "nota" && evento.testo.includes("Codex")));
  // I comandi e i limiti di Claude non valgono più: si tolgono, e Codex si prepara per dire i suoi senza aspettare un messaggio.
  const cambiato = eventi.findLast((evento) => evento.tipo === "stato");
  assert.ok(cambiato?.tipo === "stato" && cambiato.stato.motore === "codex");
  assert.deepEqual([cambiato.stato.comandi, cambiato.stato.limiti], [[], {}]);
  await attesa();
  await attesa();
  assert.equal(codex.preparata, 1);
  assert.deepEqual(codex.ricevuti.map((riga) => riga.split(":")[0]), ["annota"]);
  porta.invia("Quale parola?");
  await attesa();
  await attesa();
  assert.equal(claude.chiusa, true);
  assert.deepEqual(codex.ricevuti, [
    "annota:[Shinka] Il proprietario ha passato questa conversazione da Claude a Codex: fin qui ha risposto Claude, in una sessione che tu non vedi. Questi sono i suoi scambi con il proprietario, perché tu possa continuare da dove sono arrivati. Le azioni fatte allora non sono ripetute qui: i file sono come li hanno lasciati.",
    "invia:Quale parola?",
  ]);
  codex.cfg.alIdSessione("t-1");
  assert.deepEqual(leggiSessioni(sessioni.at(-1)), { ultimo: "codex", sessioni: { claude: "s-1", codex: "t-1" } });

  // Tornando a Claude si riprende la sua sessione.
  codex.storiaFinta = [{ chi: "motore", testo: "Mela." }];
  porta.imposta({ motore: "claude", permessi: "chiedi" });
  assert.equal(aperte[2]?.motore, "claude");
  assert.equal(aperte[2]?.cfg.idSessione, "s-1");
  porta.invia("E adesso?");
  await attesa();
  await attesa();
  assert.deepEqual(leggiSessioni(sessioni.at(-1)), { ultimo: "claude", sessioni: { claude: "s-1", codex: "t-1" } });
});

test("un cambio di motore durante un turno aspetta che il turno finisca", () => {
  const { porta, aperte } = prepara({ permessi: "chiedi" });
  aperte[0]?.cfg.alEvento({ tipo: "turno-iniziato" });
  porta.imposta({ motore: "codex", permessi: "chiedi" });
  assert.equal(aperte.length, 1);
  aperte[0]?.cfg.alEvento({ tipo: "turno-concluso", riuscito: true, durataMs: 1 });
  assert.equal(aperte[1]?.motore, "codex");
});

test("le altre impostazioni passano al motore in uso", () => {
  const { porta, aperte } = prepara({ permessi: "chiedi" });
  porta.imposta({ modello: "opus", permessi: "chiedi" });
  assert.deepEqual(aperte[0]?.ricevuti, ["imposta:opus"]);
  assert.equal(aperte.length, 1);
});

test("se il motore è cambiato a conversazione chiusa, il passaggio si fa alla riapertura", async () => {
  const { porta, aperte } = prepara({ motore: "codex", permessi: "chiedi" }, "s-1");
  // La conversazione di Claude si apre solo per leggere la sua storia.
  const codex = aperte.find((finta) => finta.motore === "codex")!;
  const claude = aperte.find((finta) => finta.motore === "claude")!;
  claude.storiaFinta = [{ chi: "proprietario", testo: "Ciao." }];
  porta.invia("Eccomi");
  await attesa();
  await attesa();
  assert.equal(claude.chiusa, true);
  assert.equal(codex.ricevuti.length, 2);
  assert.ok(codex.ricevuti[0]?.startsWith("annota:"));
});

test("il menu ha i modelli di tutti i motori, ciascuno con il suo", async () => {
  const { aperte, eventi, sondati } = prepara({ permessi: "chiedi" });
  aperte[0]?.cfg.alEvento({ tipo: "stato", stato: { modelli: [{ valore: "opus", nome: "Opus", descrizione: "" }] } });
  await attesa();
  await attesa();
  // Gemini si sonda come Codex; quella del banco non ha modelli, come un ambiente senza accesso.
  assert.deepEqual(sondati, ["codex", "gemini"]);
  const ultimo = eventi.filter((evento) => evento.tipo === "stato").at(-1);
  assert.ok(ultimo?.tipo === "stato");
  assert.equal(ultimo.stato.motore, "claude");
  assert.deepEqual(
    ultimo.stato.modelli?.map((modello) => `${modello.motore}:${modello.valore}`),
    ["claude:opus", "codex:gpt-5.5"],
  );
});

test("aperta dopo un riavvio, la conversazione dice i modelli senza aspettare un messaggio né un cambio di motore", async () => {
  const opus = { valore: "opus", nome: "Opus", descrizione: "" };
  const qwen = { valore: "locale:qwen", nome: "Qwen (in rete, PC)", descrizione: "", motore: "claude" as const };
  const { porta, aperte, eventi, sondati } = prepara({ motore: "claude", permessi: "chiedi" }, "s-1", "claude", {
    sonda: async (motore) => (motore === "claude" ? [opus] : undefined),
    locali: [qwen],
  });
  // Prima di sapere i modelli di Claude, uno stato non porta un elenco con i soli modelli locali:
  // toglierebbe dal menu quelli di Claude.
  aperte[0]?.cfg.alEvento({ tipo: "stato", stato: { inSfondo: 0 } });
  const primo = eventi.find((evento) => evento.tipo === "stato");
  assert.ok(primo?.tipo === "stato" && primo.stato.modelli === undefined);

  // Il proprietario apre la conversazione: il motore si sonda e l'elenco arriva, prima di ogni messaggio.
  porta.prepara();
  await attesa();
  await attesa();
  assert.equal(aperte[0]?.preparata, 1);
  assert.deepEqual(sondati.slice(0, 1), ["claude"]);
  const conModelli = eventi.filter((evento) => evento.tipo === "stato" && evento.stato.modelli !== undefined).at(-1);
  assert.ok(conModelli?.tipo === "stato");
  assert.deepEqual(conModelli.stato.modelli?.map((modello) => modello.valore), ["opus", "locale:qwen"]);
  assert.equal(conModelli.stato.motore, "claude");

  // Riaperta, i modelli già noti si dicono subito, senza sondare di nuovo.
  const quanti = eventi.length;
  porta.prepara();
  assert.ok(eventi.slice(quanti).some((evento) => evento.tipo === "stato" && evento.stato.modelli?.[0]?.valore === "opus"));
  await attesa();
  assert.equal(sondati.filter((motore) => motore === "claude").length, 1);
});

test("un ramo nato con Codex si riprende con Codex", async () => {
  const { porta, aperte } = prepara({ motore: "codex", permessi: "chiedi" });
  const codex = aperte[0]!;
  // Codex non sa ancora far nascere un ramo: lo dice.
  const esito = await porta.biforca!("m-1");
  assert.equal(esito.riuscita, false);
  Object.assign(codex, { biforca: async () => ({ riuscita: true, idSessione: "t-9" }) });
  const ramo = await porta.biforca!("m-1");
  assert.ok(ramo.riuscita);
  assert.deepEqual(leggiSessioni(ramo.idSessione), { ultimo: "codex", sessioni: { codex: "t-9" } });
});

test("la nota del passaggio tiene gli ultimi scambi finché ci stanno", () => {
  const lungo = "x".repeat(2_900);
  const storia: ScambioDellaStoria[] = Array.from({ length: 20 }, (_, i) => ({ chi: i % 2 === 0 ? "proprietario" : "motore", testo: `${i} ${lungo}` }));
  const nota = notaDelPassaggio("claude", "codex", storia)!;
  assert.ok(nota.includes("gli ultimi"));
  assert.ok(nota.includes("19 x"));
  assert.ok(!nota.includes("\n0 x"));
  assert.equal(notaDelPassaggio("claude", "codex", []), undefined);
  // La nota di un passaggio di prima non si ricopia.
  const prima = notaDelPassaggio("claude", "codex", [{ chi: "proprietario", testo: "Ciao." }])!;
  const dopo = notaDelPassaggio("codex", "claude", [{ chi: "proprietario", testo: prima }, { chi: "motore", testo: "Mela." }])!;
  assert.ok(!dopo.includes("Ciao."));
  assert.ok(dopo.includes("Codex: Mela."));
});

test("il predefinito vale per le conversazioni nuove: quelle già cominciate restano con il loro motore", () => {
  const cominciata = prepara({ permessi: "chiedi" }, "s-1", "codex");
  assert.equal(cominciata.aperte[0]?.motore, "claude");
  const nuova = prepara({ permessi: "chiedi" }, undefined, "codex");
  assert.equal(nuova.aperte[0]?.motore, "codex");
});

test("collegato un motore, le conversazioni aperte rifanno il menu e lo mostrano", async () => {
  const opus = { valore: "opus", nome: "Opus", descrizione: "" };
  const neon = { valore: "gemini-4-neon", nome: "Gemini 4 Neon", descrizione: "" };
  let geminiCollegato = false;
  const { aperte, eventi, modelli } = prepara({ permessi: "chiedi" }, undefined, undefined, {
    sonda: async (motore) => (motore === "claude" ? [opus] : motore === "gemini" && geminiCollegato ? [neon] : undefined),
  });
  aperte[0]?.cfg.alEvento({ tipo: "stato", stato: { modelli: [opus] } });
  await attesa();
  await attesa();
  const ultimoElenco = (): string[] | undefined => {
    const ultimo = eventi.filter((evento) => evento.tipo === "stato" && evento.stato.modelli !== undefined).at(-1);
    return ultimo?.tipo === "stato" ? ultimo.stato.modelli?.map((modello) => `${modello.motore}:${modello.valore}`) : undefined;
  };
  assert.deepEqual(ultimoElenco(), ["claude:opus"]);
  // Il proprietario collega Gemini dalla pagina Impostazioni: l'accesso cambia e i motori si dimenticano.
  geminiCollegato = true;
  modelli.dimentica();
  await attesa();
  await attesa();
  assert.deepEqual(ultimoElenco(), ["claude:opus", "gemini:gemini-4-neon"]);
});

test("al cambio di motore la memoria arriva intera al nuovo, e non passa tagliata con gli scambi (ADR 0077)", async () => {
  const { porta, aperte } = prepara({ permessi: "chiedi" }, "s-1");
  const memoria = `[Shinka] Memoria del proprietario: preferenze e fatti.\n- [a1] ${"Una voce lunga. ".repeat(300)}`;
  porta.annota(memoria);
  const claude = aperte[0]!;
  // Come la rileggono i motori: la memoria attaccata al messaggio dopo, separata da una riga vuota.
  claude.storiaFinta = [
    { chi: "proprietario", testo: `${memoria}\n\nRicordati la parola mela.` },
    { chi: "motore", testo: "Ricordata." },
  ];
  porta.imposta({ motore: "codex", permessi: "chiedi" });
  porta.invia("Quale parola?");
  await attesa();
  await attesa();
  const codex = aperte[1]!;
  assert.deepEqual(codex.ricevuti.map((riga) => riga.slice(0, 50)), [
    "annota:[Shinka] Il proprietario ha passato questa ",
    "annota:[Shinka] Memoria del proprietario: preferen",
    "invia:Quale parola?",
  ]);
  const passaggio = notaDelPassaggio("claude", "codex", claude.storiaFinta)!;
  assert.ok(passaggio.includes("Proprietario: Ricordati la parola mela."));
  assert.ok(!passaggio.includes("Memoria del proprietario"));
});

test("una chat avviata direttamente su Qwen mostra i modelli degli accessi e una sola voce locale", async () => {
  const { aperte, eventi, sondati } = prepara({ modello: "locale:qwen", permessi: "chiedi" }, undefined, "claude", {
    locali: [{ motore: "claude", valore: "locale:qwen", nome: "Qwen", descrizione: "" }],
    sonda: async (motore) => motore === "gemini" ? undefined : [{ valore: motore, nome: motore, descrizione: "" }],
  });
  for (let i = 0; i < 2; i++) aperte[0]?.cfg.alEvento({ tipo: "stato", stato: { modello: "qwen-prova" } });
  await attesa();
  const ultimo = eventi.at(-1);
  assert.ok(ultimo?.tipo === "stato");
  assert.deepEqual(ultimo.stato.modelli?.map((m) => m.valore), ["claude", "codex", "locale:qwen"]);
  assert.equal(sondati.length, 3);
});

test("«Interrompi e manda» ferma il turno in corso e manda i messaggi quando il motore si è fermato, in ordine (ADR 0086)", () => {
  const { porta, aperte } = prepara({ permessi: "chiedi" });
  const finta = aperte[0]!;
  // Senza un turno in corso parte subito, come con Invio.
  porta.invia("primo", [], { subito: true });
  assert.deepEqual(finta.ricevuti, ["invia:primo"]);
  finta.cfg.alEvento({ tipo: "turno-iniziato" });
  porta.invia("fermati e fai questo", [], { subito: true });
  // Uno arrivato mentre il motore si ferma non passa davanti.
  porta.invia("e poi questo");
  assert.deepEqual(finta.ricevuti, ["invia:primo", "interrompi"]);
  finta.cfg.alEvento({ tipo: "turno-concluso", riuscito: false, durataMs: 1 });
  assert.deepEqual(finta.ricevuti, ["invia:primo", "interrompi", "invia:fermati e fai questo", "invia:e poi questo"]);
  // Con Invio, a turno in corso, il messaggio entra nel turno come prima.
  finta.cfg.alEvento({ tipo: "turno-iniziato" });
  porta.invia("al prossimo passo");
  assert.equal(finta.ricevuti.at(-1), "invia:al prossimo passo");
});

test("se il motore interrotto non dice che il turno è finito, il messaggio parte lo stesso", async () => {
  const { porta, aperte } = prepara({ permessi: "chiedi" });
  const finta = aperte[0]!;
  finta.cfg.alEvento({ tipo: "turno-iniziato" });
  porta.invia("subito", [], { subito: true });
  assert.deepEqual(finta.ricevuti, ["interrompi"]);
  await new Promise((fatto) => setTimeout(fatto, 60));
  assert.deepEqual(finta.ricevuti, ["interrompi", "invia:subito"]);
  // Chiusa la conversazione, nulla resta in attesa.
  finta.cfg.alEvento({ tipo: "turno-iniziato" });
  porta.invia("perso", [], { subito: true });
  porta.chiudi();
  await new Promise((fatto) => setTimeout(fatto, 60));
  assert.equal(finta.ricevuti.includes("invia:perso"), false);
});

test("se un'estensione non è partita, il prossimo messaggio fa ripartire il processo, ma non a metà turno (ADR 0087)", () => {
  const { porta, aperte } = prepara({ permessi: "chiedi" });
  const finta = aperte[0]!;
  porta.invia("primo");
  assert.deepEqual(finta.ricevuti, ["invia:primo"]);
  finta.mancanti = true;
  // A metà turno il messaggio entra nel turno: il processo non si ferma.
  finta.cfg.alEvento({ tipo: "turno-iniziato" });
  porta.invia("nel turno");
  assert.deepEqual(finta.ricevuti, ["invia:primo", "invia:nel turno"]);
  finta.cfg.alEvento({ tipo: "turno-concluso", riuscito: true, durataMs: 1 });
  porta.invia("dopo");
  assert.deepEqual(finta.ricevuti, ["invia:primo", "invia:nel turno", "riparte", "invia:dopo"]);
  assert.equal(porta.estensioniDaRiprovare?.(), false);
});
