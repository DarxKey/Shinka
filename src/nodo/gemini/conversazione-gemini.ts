/**
 * Una conversazione di Shinka che lavora con Gemini (ADR 0075): una sessione di Antigravity CLI in
 * modo ACP, tenuta aperta tra un messaggio e l'altro. Fa ciò che fanno le conversazioni con Claude e
 * con Codex attraverso la stessa porta: il centro non vede la differenza.
 *
 * Testo, ragionamento, azioni, permessi nei quattro modi, interruzione, ripresa, token, modelli e
 * livello di ragionamento, comandi «/», gli strumenti di Shinka e delle estensioni (raccolti da
 * Shinka e offerti attraverso il ponte, ADR 0076), e i comandi in sfondo di Shinka, perché Antigravity non avvisa quando finisce
 * un comando lanciato in sfondo (ADR 0073). Non ci sono, per ora: ripartire da un messaggio, i rami,
 * la domanda a parte e il pannello delle modifiche.
 */

import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { eImmagine, nomeSicuro, type Allegato } from "../../protocollo/allegati.ts";
import type { DecisionePermesso, Domanda, PortaConversazione, RispostaAlleDomande, ScambioDellaStoria } from "../../protocollo/eventi.ts";
import { DomandeInSospeso } from "../domande.ts";
import type { ImpostazioniConversazione, ModoPermessi } from "../../protocollo/impostazioni.ts";
import { istruzioniDelloStile } from "../../protocollo/stili.ts";
import type { ConfigurazioneConversazione } from "../conversazione.ts";
import { ComandiInSfondo, ISTRUZIONI_IN_SFONDO, messaggioDiFine, notaDiFine, SPAZIO_SFONDO, STRUMENTO_AVVIA, strumentiInSfondo } from "../in-sfondo.ts";
import { ClienteAcp, ErroreGemini, SENZA_ACCESSO, type RispostaAlProgramma } from "./cliente.ts";
import { istruzioniDeiNomi } from "../nomi-degli-strumenti.ts";
import { RaccoltaStrumenti, SPAZIO_ESTESI, STRUMENTO_DESCRIVI } from "../raccolta-strumenti.ts";
import { cartellaDelleSkill, type CartellaDelleSkill } from "../skill-agenti.ts";
import { PonteStrumenti, type ServerMcpAcp } from "./ponte-strumenti.ts";
import { modelliDiGemini, TraduzioneGemini } from "./traduzione.ts";
import { EstensioniMancanti, type NonPartita } from "../estensioni-mancanti.ts";

const INATTIVITA_PREDEFINITA_MS = 15 * 60 * 1000;
const SENZA_ACCESSO_IN_PAROLE = "Gemini non ha un accesso in questo ambiente: collegalo dalla pagina Impostazioni, alla voce Accessi.";

export interface OpzioniGemini {
  /** Il comando che avvia Antigravity CLI, senza `acp`. Nei test, uno finto. */
  comando?: string[];
  env?: NodeJS.ProcessEnv;
}

/** Il modo di Antigravity che corrisponde al modo dei permessi di Shinka. */
export function modoDiGemini(permessi: ModoPermessi): string {
  switch (permessi) {
    case "chiedi":
      return "default";
    case "modifiche-libere":
      return "accept-edits";
    case "automatico":
    case "senza-permessi":
      return "auto";
  }
}

interface PermessoInAttesa {
  risolvi(risposta: RispostaAlProgramma): void;
  si: string;
  sempre: string | undefined;
  no: string;
}

/** Le scelte di una richiesta di permesso: quella per sì, per sì sempre, per no. */
function sceltePermesso(opzioni: unknown): { si: string; sempre: string | undefined; no: string } {
  const elenco = Array.isArray(opzioni) ? (opzioni as { optionId?: unknown; kind?: unknown }[]) : [];
  const di = (genere: string): string | undefined => {
    const trovata = elenco.find((voce) => voce.kind === genere)?.optionId;
    return typeof trovata === "string" ? trovata : undefined;
  };
  return { si: di("allow_once") ?? di("allow_always") ?? "allow", sempre: di("allow_always"), no: di("reject_once") ?? di("reject_always") ?? "deny" };
}

export class ConversazioneGemini implements PortaConversazione {
  readonly #cfg: ConfigurazioneConversazione;
  readonly #o: OpzioniGemini;
  #impostazioni: ImpostazioniConversazione;
  /** Le impostazioni già date alla sessione aperta: si mandano solo quelle cambiate. */
  #date: { modello?: string; impegno?: string; modo?: string } = {};
  #idSessione: string | undefined;
  #cliente: Promise<ClienteAcp> | undefined;
  #ponte: PonteStrumenti | undefined;
  /** Gli strumenti MCP della sessione, raccolti da Shinka (ADR 0076). */
  #raccolta: RaccoltaStrumenti | undefined;
  /** La copia delle skill di Shinka e dei plugin, che Antigravity legge da `.agents/skills` (ADR 0077). */
  #skill: CartellaDelleSkill | undefined;
  readonly #traduzione: TraduzioneGemini;
  /** Gli spazi di strumenti MCP dati alla sessione: per riconoscerne le azioni. */
  #spazi: string[] = [];
  /** I messaggi mandati e non ancora conclusi: il turno finisce quando arriva a zero. */
  #richiesteInCorso = 0;
  /** Il proprietario ha interrotto il turno: vale anche se la sessione non era ancora aperta. */
  #interruzioneChiesta = false;
  /** Le estensioni che nell'ultimo avvio non sono partite (ADR 0087). */
  readonly #mancanti: EstensioniMancanti;
  #inizioTurno = 0;
  #token = { ingresso: 0, uscita: 0 };
  readonly #note: string[] = [];
  readonly #permessi = new Map<string, PermessoInAttesa>();
  readonly #domande: DomandeInSospeso;
  /** Le domande in attesa si annullano quando il turno finisce. */
  #fineDelTurno = new AbortController();
  readonly #inSfondo: ComandiInSfondo;
  #timerInattivita: NodeJS.Timeout | undefined;
  #modelliRiferiti = false;

  constructor(cfg: ConfigurazioneConversazione, opzioni: OpzioniGemini = {}) {
    this.#cfg = cfg;
    this.#o = opzioni;
    this.#mancanti = new EstensioniMancanti(cfg.alEvento);
    this.#impostazioni = cfg.impostazioni;
    this.#idSessione = cfg.idSessione === undefined || cfg.idSessione === "" ? undefined : cfg.idSessione;
    this.#traduzione = new TraduzioneGemini(() => this.#spazi);
    this.#domande = new DomandeInSospeso(cfg.alEvento);
    this.#inSfondo = new ComandiInSfondo(cfg.cartella, (voce) => {
      cfg.alEvento({ tipo: "nota", testo: notaDiFine(voce) });
      this.istruisci(messaggioDiFine(voce));
    });
  }

  get #inTurno(): boolean {
    return this.#richiesteInCorso > 0;
  }

  prepara(): void {
    void this.#pronto().catch(() => {});
    this.#armaInattivita();
  }

  invia(testo: string, allegati: Allegato[] = []): void {
    // Mentre Gemini aspetta le risposte alle sue domande, un messaggio scritto in chat è la risposta.
    if (this.#domande.inAttesa && allegati.length === 0 && testo.trim() !== "") {
      this.#cfg.alEvento({ tipo: "messaggio-proprietario", id: randomUUID(), testo });
      this.#domande.rispondiInChat(testo);
      return;
    }
    const id = randomUUID();
    const immagini = allegati.filter((allegato) => eImmagine(allegato.tipo));
    const salvati = this.#salva(allegati.filter((allegato) => !eImmagine(allegato.tipo)));
    this.#cfg.alEvento({
      tipo: "messaggio-proprietario",
      id,
      testo,
      ...(immagini.length === 0 ? {} : { immagini: immagini.map(({ tipo, dati }) => ({ tipo, dati })) }),
      ...(salvati.length === 0 ? {} : { file: salvati }),
    });
    const nota = salvati.length === 0 ? "" : `[Il proprietario ha allegato questi file, salvati nella cartella di lavoro: ${salvati.map((nome) => `allegati/${nome}`).join(", ")}]`;
    const scritto = [testo.trim(), nota].filter((parte) => parte !== "").join("\n\n");
    this.#manda([...this.#note.splice(0), scritto].filter((parte) => parte !== ""), immagini);
  }

  istruisci(testo: string): void {
    this.#manda([...this.#note.splice(0), testo], []);
  }

  annota(testo: string): void {
    // Arriva con il prossimo messaggio: in ACP ogni messaggio fa rispondere.
    this.#note.push(testo);
  }

  imposta(impostazioni: ImpostazioniConversazione): void {
    this.#impostazioni = impostazioni;
  }

  rispondiDomande(idDomande: string, risposta: RispostaAlleDomande): boolean {
    return this.#domande.rispondi(idDomande, risposta);
  }

  decidiPermesso(idPermesso: string, decisione: DecisionePermesso, sempre?: boolean): boolean {
    const inAttesa = this.#permessi.get(idPermesso);
    if (inAttesa === undefined) return false;
    this.#permessi.delete(idPermesso);
    const scelta = decisione === "approvato" ? (sempre === true && inAttesa.sempre !== undefined ? inAttesa.sempre : inAttesa.si) : inAttesa.no;
    inAttesa.risolvi({ risultato: { outcome: { outcome: "selected", optionId: scelta } } });
    this.#cfg.alEvento({ tipo: "permesso-deciso", idPermesso, decisione, ...(sempre === true && decisione === "approvato" ? { sempre: true as const } : {}) });
    return true;
  }

  async interrompi(): Promise<void> {
    if (!this.#inTurno) return;
    // Se la sessione si sta ancora aprendo, il messaggio non parte: il turno finisce come interrotto.
    this.#interruzioneChiesta = true;
    if (this.#idSessione === undefined || this.#cliente === undefined) return;
    const cliente = await this.#cliente.catch(() => undefined);
    cliente?.notifica("session/cancel", { sessionId: this.#idSessione });
    // Le richieste di permesso in attesa si abbandonano.
    for (const [idPermesso, inAttesa] of [...this.#permessi]) {
      this.#permessi.delete(idPermesso);
      inAttesa.risolvi({ risultato: { outcome: { outcome: "cancelled" } } });
      this.#cfg.alEvento({ tipo: "permesso-deciso", idPermesso, decisione: "negato" });
    }
  }

  /** La conversazione si chiude davvero: con lei i suoi comandi in sfondo. */
  chiudi(): void {
    this.#inSfondo.fermaTutti();
    this.#spegni();
  }

  ricaricaEstensioni(): void {
    if (!this.#inTurno) this.#spegni();
  }

  estensioniDaRiprovare(): boolean {
    return this.#mancanti.daRiprovare;
  }

  /** Le skill sono cambiate: al prossimo messaggio il programma riparte con la copia nuova. */
  ricaricaSkill(): void {
    if (!this.#inTurno) this.#spegni();
  }

  /** I messaggi e le risposte della sessione, come li rilegge Antigravity: per passarla a un altro motore. */
  async storia(): Promise<ScambioDellaStoria[]> {
    if (this.#idSessione === undefined) return [];
    const scambi: ScambioDellaStoria[] = [];
    const aggiungi = (chi: ScambioDellaStoria["chi"], frammento: string): void => {
      const ultimo = scambi.at(-1);
      if (ultimo?.chi === chi) ultimo.testo += frammento;
      else scambi.push({ chi, testo: frammento });
    };
    const cliente = await ClienteAcp.avvia({
      ...this.#comune(),
      alNotificato: (metodo, parametri) => {
        if (metodo !== "session/update") return;
        const aggiornamento = parametri.update as { sessionUpdate?: unknown; content?: { text?: unknown } } | undefined;
        const testo = typeof aggiornamento?.content?.text === "string" ? aggiornamento.content.text : "";
        if (aggiornamento?.sessionUpdate === "user_message_chunk") aggiungi("proprietario", testo);
        if (aggiornamento?.sessionUpdate === "agent_message_chunk") aggiungi("motore", testo);
      },
      allaRichiesta: async () => ({ errore: "Shinka sta solo rileggendo la conversazione." }),
      allaFine: () => {},
    });
    try {
      await cliente.richiedi("session/load", { sessionId: this.#idSessione, cwd: this.#cfg.cartella, mcpServers: [] }, 120_000);
    } catch {
      return [];
    } finally {
      cliente.chiudi();
    }
    return scambi.filter((scambio) => scambio.testo.trim() !== "");
  }

  #comune(): { comando?: string[]; env?: NodeJS.ProcessEnv; cwd: string } {
    return { ...(this.#o.comando === undefined ? {} : { comando: this.#o.comando }), ...(this.#o.env === undefined ? {} : { env: this.#o.env }), cwd: this.#cfg.cartella };
  }

  /** Spegne il programma, che riparte al prossimo messaggio: i comandi in sfondo vanno avanti. */
  #spegni(): void {
    this.#disarmaInattivita();
    const cliente = this.#cliente;
    this.#cliente = undefined;
    this.#date = {};
    void cliente?.then((aperto) => aperto.chiudi()).catch(() => {});
    this.#ponte?.chiudi();
    this.#ponte = undefined;
    void this.#raccolta?.chiudi();
    this.#raccolta = undefined;
    void this.#skill?.chiudi();
    this.#skill = undefined;
  }

  /** Le istruzioni che Shinka aggiunge a quelle di Antigravity: le sue, i comandi in sfondo e lo stile. */
  #istruzioni(): string {
    const proprie = this.#cfg.istruzioni === "claude-code" ? this.#cfg.istruzioniAggiunte : typeof this.#cfg.istruzioni === "function" ? this.#cfg.istruzioni() : this.#cfg.istruzioni;
    const stile = this.#impostazioni.stile === undefined ? undefined : istruzioniDelloStile(this.#impostazioni.stile);
    return [proprie, ISTRUZIONI_IN_SFONDO, this.#raccolta?.indice(), istruzioniDeiNomi("gemini"), stile].filter((parte) => parte !== undefined && parte !== "").join("\n\n");
  }

  /**
   * I server MCP della sessione. Tutti passano da Shinka (ADR 0076): i suoi strumenti, i comandi in
   * sfondo e le estensioni, locali o remote, raccolti e offerti di nuovo attraverso il ponte; quelli
   * troppo lunghi per Antigravity attraverso lo spazio `estesi`.
   */
  async #serverMcp(): Promise<ServerMcpAcp[]> {
    const tutti = { ...this.#cfg.strumentiNostri?.(), [SPAZIO_SFONDO]: strumentiInSfondo(this.#inSfondo) };
    const mancanti: NonPartita[] = [];
    if (this.#cfg.estensioni !== undefined) {
      const { server: delleEstensioni, nonPartite } = await this.#cfg.estensioni.server(undefined, "gemini");
      mancanti.push(...nonPartite);
      Object.assign(tutti, delleEstensioni);
    }
    const raccolta = await RaccoltaStrumenti.apri(tutti, {
      cwd: this.#cfg.cartella,
      alNonPartito: (nome, motivo) => mancanti.push({ nome, motivo }),
    });
    this.#mancanti.esito(mancanti);
    this.#raccolta = raccolta;
    const ponte = await PonteStrumenti.apri((spazio) => raccolta.serverPer(spazio));
    this.#ponte = ponte;
    this.#spazi = raccolta.spazi();
    return this.#spazi.map((spazio) => ponte.serverPer(spazio));
  }

  /** Avvia il programma, se serve, e apre o riprende la sessione. */
  #pronto(): Promise<ClienteAcp> {
    if (this.#cliente !== undefined) return this.#cliente;
    let avvio: Promise<ClienteAcp> | undefined = undefined;
    avvio = (async () => {
      const cliente = await ClienteAcp.avvia({
        ...this.#comune(),
        alNotificato: (metodo, parametri) => this.#notificato(metodo, parametri),
        allaRichiesta: (metodo, parametri) => this.#richiesta(metodo, parametri),
        allaFine: (motivo) => {
          if (this.#cliente !== avvio) return;
          this.#cliente = undefined;
          this.#ponte?.chiudi();
          this.#ponte = undefined;
          void this.#raccolta?.chiudi();
          this.#raccolta = undefined;
          void this.#skill?.chiudi();
          this.#skill = undefined;
          if (this.#inTurno) this.#chiudiTurno(motivo);
        },
      });
      try {
        const mcpServers = await this.#serverMcp();
        const istruzioni = this.#istruzioni();
        const plugin = [...(this.#cfg.cartellaSkill === undefined ? [] : [this.#cfg.cartellaSkill]), ...(this.#cfg.estensioni?.plugin(undefined, "gemini") ?? [])];
        this.#skill = await cartellaDelleSkill(plugin);
        const comune = {
          cwd: this.#cfg.cartella,
          mcpServers,
          ...(this.#skill === undefined ? {} : { additionalDirectories: [this.#skill.radice] }),
          ...(cliente.capacita.istruzioniAggiunte && istruzioni !== "" ? { _meta: { antigravity: { systemPrompt: { append: istruzioni } } } } : {}),
        };
        let risposta: { sessionId?: unknown; configOptions?: unknown } | undefined;
        if (this.#idSessione !== undefined) {
          try {
            risposta = (await cliente.richiedi("session/resume", { sessionId: this.#idSessione, ...comune })) as typeof risposta;
          } catch (errore) {
            if (errore instanceof ErroreGemini && errore.codice === SENZA_ACCESSO) throw errore;
            this.#cfg.alEvento({ tipo: "errore", messaggio: "La conversazione precedente con Gemini non si può riprendere: ne comincia una nuova." });
            this.#idSessione = undefined;
            this.#cfg.alIdSessione("");
          }
        }
        if (this.#idSessione === undefined) {
          risposta = (await cliente.richiedi("session/new", comune)) as typeof risposta;
          if (typeof risposta?.sessionId !== "string") throw new ErroreGemini("Gemini non ha aperto la sessione.");
          this.#idSessione = risposta.sessionId;
          this.#cfg.alIdSessione(risposta.sessionId);
        }
        if (!this.#modelliRiferiti) {
          const modelli = modelliDiGemini(risposta?.configOptions);
          if (modelli.length > 0) {
            this.#modelliRiferiti = true;
            this.#cfg.alEvento({ tipo: "stato", stato: { motore: "gemini", modelli } });
          }
        }
        return cliente;
      } catch (errore) {
        // Chiuso qui, il turno lo conclude chi ha mandato il messaggio: non la fine del processo.
        if (this.#cliente === avvio) this.#cliente = undefined;
        cliente.chiudi();
        throw errore;
      }
    })();
    this.#cliente = avvio;
    avvio.catch(() => {
      if (this.#cliente === avvio) this.#cliente = undefined;
      this.#ponte?.chiudi();
      this.#ponte = undefined;
      void this.#raccolta?.chiudi();
      this.#raccolta = undefined;
      void this.#skill?.chiudi();
      this.#skill = undefined;
    });
    return avvio;
  }

  /** Dà alla sessione modello, livello di ragionamento e modo, se sono cambiati. */
  async #allinea(cliente: ClienteAcp): Promise<void> {
    const sessionId = this.#idSessione;
    if (sessionId === undefined) return;
    const { modello, impegno, permessi } = this.#impostazioni;
    const voluti = {
      ...(modello === undefined ? {} : { modello }),
      ...(impegno === undefined ? {} : { impegno: impegno === "max" ? "xhigh" : impegno }),
      modo: modoDiGemini(permessi),
    };
    const imposta = async (configId: string, value: string): Promise<void> => {
      await cliente.richiedi("session/set_config_option", { sessionId, configId, value }, 30_000).catch((errore: unknown) => {
        this.#cfg.alEvento({ tipo: "errore", messaggio: `Gemini non ha accettato ${configId} = ${value}: ${errore instanceof Error ? errore.message : String(errore)}` });
      });
    };
    if (voluti.modello !== undefined && voluti.modello !== this.#date.modello) await imposta("model", voluti.modello);
    if (voluti.impegno !== undefined && voluti.impegno !== this.#date.impegno) await imposta("thought_level", voluti.impegno);
    if (voluti.modo !== this.#date.modo) await imposta("mode", voluti.modo);
    this.#date = voluti;
  }

  #manda(testi: string[], immagini: Allegato[]): void {
    this.#disarmaInattivita();
    if (!this.#inTurno) {
      this.#inizioTurno = Date.now();
      this.#token = { ingresso: 0, uscita: 0 };
      this.#cfg.alEvento({ tipo: "turno-iniziato" });
    }
    this.#richiesteInCorso += 1;
    void (async () => {
      let esito: { stopReason?: unknown; usage?: { inputTokens?: unknown; outputTokens?: unknown } } | undefined;
      let errore: string | undefined;
      try {
        const cliente = await this.#pronto();
        await this.#allinea(cliente);
        const prompt = [
          ...testi.map((text) => ({ type: "text", text })),
          ...immagini.map((immagine) => ({ type: "image", mimeType: immagine.tipo, data: immagine.dati })),
        ];
        // Interrotto mentre la sessione si apriva: il messaggio non parte, e il turno finisce interrotto.
        esito = this.#interruzioneChiesta
          ? { stopReason: "cancelled" }
          : ((await cliente.richiedi("session/prompt", { sessionId: this.#idSessione, prompt }, 0)) as typeof esito);
      } catch (causa) {
        errore = causa instanceof ErroreGemini && causa.codice === SENZA_ACCESSO ? SENZA_ACCESSO_IN_PAROLE : `Gemini: ${causa instanceof Error ? causa.message : String(causa)}`;
      }
      const ingresso = esito?.usage?.inputTokens;
      const uscita = esito?.usage?.outputTokens;
      if (typeof ingresso === "number") this.#token.ingresso += ingresso;
      if (typeof uscita === "number") this.#token.uscita += uscita;
      this.#richiesteInCorso = Math.max(0, this.#richiesteInCorso - 1);
      if (this.#richiesteInCorso > 0) return;
      this.#concludi(esito?.stopReason, errore);
    })();
  }

  #concludi(motivo: unknown, errore: string | undefined): void {
    this.#interruzioneChiesta = false;
    this.#domande.annullaTutte();
    this.#fineDelTurno.abort();
    this.#fineDelTurno = new AbortController();
    for (const evento of this.#traduzione.chiudi()) {
      // Antigravity può chiudere con end_turn anche quando restituisce soltanto
      // l'avviso di quota. Una citazione in una risposta normale non è un errore.
      if (motivo === "end_turn" && evento.tipo === "testo-concluso") {
        const quota = /^⚠️?\s*Individual quota reached\. Please upgrade your subscription to increase your limits\. Resets in ((?:\d+[hms]\s*){1,3})\.?$/.exec(evento.testo.trim());
        if (quota) errore = `Gemini ha esaurito la quota individuale. Ripristino indicato fra ${quota[1]?.trim()}.`;
      }
      this.#cfg.alEvento(evento);
    }
    const interrotto = motivo === "cancelled";
    const riuscito = errore === undefined && (motivo === "end_turn" || interrotto || motivo === "max_turn_requests" || motivo === "max_tokens");
    if (errore !== undefined) this.#cfg.alEvento({ tipo: "errore", messaggio: errore });
    this.#cfg.alEvento({
      tipo: "turno-concluso",
      riuscito,
      durataMs: Date.now() - this.#inizioTurno,
      ...(interrotto ? { interrotto: true } : {}),
      ...(!riuscito ? { errore: errore ?? (motivo === "refusal" ? "Gemini si è rifiutato di continuare." : "Gemini non ha finito il turno.") } : {}),
      ...(this.#token.ingresso + this.#token.uscita > 0 ? { token: { ...this.#token } } : {}),
    });
    this.#armaInattivita();
  }

  /** Il programma si è chiuso a metà turno. */
  #chiudiTurno(motivo: string): void {
    for (const [idPermesso, inAttesa] of [...this.#permessi]) {
      this.#permessi.delete(idPermesso);
      inAttesa.risolvi({ risultato: { outcome: { outcome: "cancelled" } } });
      this.#cfg.alEvento({ tipo: "permesso-deciso", idPermesso, decisione: "negato" });
    }
    this.#richiesteInCorso = 0;
    this.#concludi(undefined, motivo);
  }

  #notificato(metodo: string, parametri: Record<string, unknown>): void {
    if (metodo !== "session/update" || parametri.sessionId !== this.#idSessione) return;
    const aggiornamento = parametri.update;
    if (typeof aggiornamento !== "object" || aggiornamento === null) return;
    for (const evento of this.#traduzione.aggiornamento(aggiornamento as Record<string, unknown>)) {
      this.#cfg.alEvento(evento.tipo === "stato" ? { tipo: "stato", stato: { ...evento.stato, motore: "gemini" } } : evento);
    }
  }

  /** Il programma chiede un permesso: lo dà Shinka da sé, o lo chiede al proprietario. */
  async #richiesta(metodo: string, parametri: Record<string, unknown>): Promise<RispostaAlProgramma> {
    if (metodo === "elicitation/create") return this.#domandeDiGemini(parametri);
    if (metodo !== "session/request_permission") return { errore: `Shinka non sa rispondere a ${metodo}.` };
    const chiamata = (parametri.toolCall ?? {}) as Record<string, unknown>;
    const { si, sempre, no } = sceltePermesso(parametri.options);
    const azione = this.#traduzione.azione(chiamata);
    const libero =
      this.#impostazioni.permessi === "senza-permessi" ||
      // Leggere lo schema di uno strumento esteso non fa nulla.
      azione.strumento === `mcp__${SPAZIO_ESTESI}__${STRUMENTO_DESCRIVI}` ||
      // Leggere e fermare un comando in sfondo non chiede nulla: il consenso l'ha avuto l'avvio.
      (azione.strumento.startsWith(`mcp__${SPAZIO_SFONDO}__`) && azione.strumento !== `mcp__${SPAZIO_SFONDO}__${STRUMENTO_AVVIA}`) ||
      this.#cfg.strumentiSenzaRichiesta.includes(azione.strumento) ||
      this.#cfg.consenteDaSe?.(azione.strumento, azione.ingresso, this.#impostazioni.permessi) === true;
    if (libero) return { risultato: { outcome: { outcome: "selected", optionId: si } } };
    const idPermesso = typeof chiamata.toolCallId === "string" && chiamata.toolCallId !== "" ? chiamata.toolCallId : randomUUID();
    return new Promise((risolvi) => {
      this.#permessi.set(idPermesso, { risolvi, si, sempre, no });
      this.#cfg.alEvento({ tipo: "permesso-richiesto", idPermesso, idAzione: idPermesso, strumento: azione.strumento, ingresso: azione.ingresso });
    });
  }

  /**
   * Gemini pone domande al proprietario (lo strumento ask_question di Antigravity): arrivano come
   * modulo, una proprietà a domanda con le scelte in `oneOf`, e le mostra la scheda delle domande.
   */
  async #domandeDiGemini(parametri: Record<string, unknown>): Promise<RispostaAlProgramma> {
    const lette = domandeDalModulo(parametri.requestedSchema);
    if (lette.length === 0) return { risultato: { action: "decline" } };
    const idDomande = typeof parametri.toolCallId === "string" && parametri.toolCallId !== "" ? parametri.toolCallId : randomUUID();
    const raccolte = await this.#domande.poni(
      lette.map((letta) => letta.domanda),
      idDomande,
      this.#fineDelTurno.signal,
    );
    if (raccolte.esito === "annullate") return { risultato: { action: "cancel" } };
    if (raccolte.esito === "saltate") return { risultato: { action: "decline" } };
    const risposte = raccolte.esito === "risposte" ? raccolte.risposte : raccolte.esito === "in-chat" ? lette.map(() => raccolte.testo) : [];
    return { risultato: { action: "accept", content: risposteAlModulo(lette, risposte) } };
  }

  /** Salva nella cartella di lavoro i file allegati che non sono immagini; restituisce i nomi. */
  #salva(allegati: Allegato[]): string[] {
    const salvati: string[] = [];
    if (allegati.length === 0) return salvati;
    const cartella = join(this.#cfg.cartella, "allegati");
    for (const allegato of allegati) {
      try {
        mkdirSync(cartella, { recursive: true });
        const nome = `${Date.now()}-${nomeSicuro(allegato.nome)}`;
        writeFileSync(join(cartella, nome), Buffer.from(allegato.dati, "base64"), { flag: "wx" });
        salvati.push(nome);
      } catch {
        this.#cfg.alEvento({ tipo: "errore", messaggio: `Non sono riuscito a salvare il file allegato "${allegato.nome}".` });
      }
    }
    return salvati;
  }

  #armaInattivita(): void {
    this.#disarmaInattivita();
    this.#timerInattivita = setTimeout(() => {
      if (!this.#inTurno) this.#spegni();
    }, this.#cfg.inattivitaMs ?? INATTIVITA_PREDEFINITA_MS);
    this.#timerInattivita.unref();
  }

  #disarmaInattivita(): void {
    if (this.#timerInattivita !== undefined) clearTimeout(this.#timerInattivita);
    this.#timerInattivita = undefined;
  }
}


/** Una domanda del modulo di Antigravity: la domanda per la scheda, e come si risponde. */
interface DomandaDelModulo {
  domanda: Domanda;
  campo: string;
  /** Il campo per una risposta scritta, se il modulo lo ha. */
  campoLibero: string | undefined;
  /** Il valore di ogni scelta, per etichetta. */
  valori: Map<string, string>;
  multipla: boolean;
}

type Proprieta = { title?: unknown; description?: unknown; type?: unknown; oneOf?: unknown; anyOf?: unknown; items?: { oneOf?: unknown; anyOf?: unknown } };

function scelteDi(elenco: unknown): { valore: string; etichetta: string }[] {
  return (Array.isArray(elenco) ? (elenco as { const?: unknown; title?: unknown }[]) : [])
    .filter((voce) => voce.const !== undefined)
    .map((voce) => ({ valore: String(voce.const), etichetta: typeof voce.title === "string" && voce.title !== "" ? voce.title : String(voce.const) }));
}

/** Le domande di un modulo di Antigravity (`elicitation/create`), nella forma di Shinka. */
export function domandeDalModulo(schema: unknown): DomandaDelModulo[] {
  const proprieta = (schema as { properties?: Record<string, Proprieta> } | undefined)?.properties ?? {};
  const domande: DomandaDelModulo[] = [];
  for (const [campo, voce] of Object.entries(proprieta)) {
    if (campo.endsWith("_other")) continue;
    const multipla = voce.type === "array";
    const scelte = scelteDi(multipla ? (voce.items?.oneOf ?? voce.items?.anyOf) : (voce.oneOf ?? voce.anyOf));
    const testo = typeof voce.title === "string" ? voce.title : typeof voce.description === "string" ? voce.description : campo;
    domande.push({
      domanda: { domanda: testo, intestazione: testo.slice(0, 40), opzioni: scelte.map((scelta) => ({ etichetta: scelta.etichetta })), piuScelte: multipla },
      campo,
      campoLibero: `${campo}_other` in proprieta ? `${campo}_other` : undefined,
      valori: new Map(scelte.map((scelta) => [scelta.etichetta, scelta.valore])),
      multipla,
    });
  }
  return domande;
}

/** Le risposte della scheda come le vuole il modulo: il valore della scelta, o il testo nel campo libero. */
export function risposteAlModulo(domande: readonly DomandaDelModulo[], risposte: readonly string[]): Record<string, unknown> {
  const contenuto: Record<string, unknown> = {};
  domande.forEach((letta, posizione) => {
    const risposta = (risposte[posizione] ?? "").trim();
    if (risposta === "") return;
    if (letta.multipla) {
      const parti = risposta.split(", ");
      const valori = parti.map((parte) => letta.valori.get(parte)).filter((valore): valore is string => valore !== undefined);
      if (valori.length === parti.length) {
        contenuto[letta.campo] = valori;
        return;
      }
    } else {
      const valore = letta.valori.get(risposta);
      if (valore !== undefined) {
        contenuto[letta.campo] = valore;
        return;
      }
    }
    // Una risposta scritta dal proprietario, fuori dalle scelte.
    if (letta.campoLibero !== undefined) contenuto[letta.campoLibero] = risposta;
    else if (letta.valori.size === 0) contenuto[letta.campo] = risposta;
  });
  return contenuto;
}
