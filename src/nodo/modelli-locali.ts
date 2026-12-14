/**
 * I modelli locali di un ambiente (ADR 0051): le estensioni «modello-locale» accese qui. Il server
 * di un modello si accende quando una conversazione lo sceglie, e resta acceso finché qualcuna lo
 * usa; dieci minuti dopo l'ultima si spegne, per liberare la scheda video. Se il server risponde già
 * sulla sua porta, acceso dal proprietario fuori da Shinka, lo si usa così com'è e non lo si spegne.
 * Mentre è acceso si misura quanta memoria della scheda video è occupata.
 */

import { execFile, spawn, type ChildProcess } from "node:child_process";
import type { Impegno, ModelloDisponibile } from "../protocollo/impostazioni.ts";
import { misureDaMetriche, RigheDelServer, type LetturaDelModello, type MisureDelModello, type StatoDelModello } from "../protocollo/monitor-modelli.ts";
import {
  ATTESA_MODELLO_LOCALE_MS,
  MODELLO_LOCALE_FERMO_MS,
  estensioneDelModello,
  valoreDelModelloLocale,
  type DefinizioneEstensione,
  type EsitoProva,
  type EstensioneDistribuita,
} from "../protocollo/estensioni.ts";

export type DefinizioneModelloLocale = Extract<DefinizioneEstensione, { tipo: "modello-locale" }>;

/** Un modello locale preso da una conversazione: va lasciato quando il suo processo finisce. */
export interface PresaDelModello {
  /** Il nome con cui il server chiama il modello. */
  modello: string;
  /** L'indirizzo del server, per Claude Code. */
  indirizzo: string;
  /** La porta su cui il server ascolta, su questa macchina. */
  porta?: number;
  /** La chiave che il server vuole, se è in rete. */
  chiave?: string;
  contesto: number;
  uscita: number;
  /** Si risolve quando il server risponde; si rifiuta, con il motivo, se non parte. */
  pronto: Promise<void>;
  /** Il picco di memoria della scheda video da quando il server è acceso, in MB, se si sa. */
  vramPiccoMb(): number | undefined;
  lascia(): void;
}

/** Ciò che una conversazione vede dei modelli locali del suo ambiente: quelli del suo progetto. */
export interface FonteModelliLocali {
  modelli(): ModelloDisponibile[];
  /** `chi` è la cartella del progetto che lo prende: la pagina dei processi mostra il server anche lì. */
  prendi(modello: string, impegno?: Impegno, chi?: string): PresaDelModello | { motivo: string };
}

/**
 * Solo i modelli locali delle estensioni scelte per il progetto, chieste ogni volta: senza una scelta,
 * tutti quelli accesi nell'ambiente.
 */
export function soloIModelliScelti(fonte: FonteModelliLocali, scelte: () => readonly string[] | undefined): FonteModelliLocali {
  const scelto = (valore: string): boolean => {
    const elenco = scelte();
    const nome = estensioneDelModello(valore);
    return elenco === undefined || (nome !== undefined && elenco.includes(nome));
  };
  return {
    modelli: () => fonte.modelli().filter((voce) => scelto(voce.valore)),
    prendi: (modello, impegno, chi) =>
      scelto(modello) ? fonte.prendi(modello, impegno, chi) : { motivo: `Il modello locale "${estensioneDelModello(modello) ?? modello}" non è tra le estensioni scelte per questo progetto.` },
  };
}

/** Come si fa partire il server. Nei test, uno finto. */
export type AvviaServer = (comando: string, argomenti: string[], variabili: Record<string, string>) => ChildProcess;

/** Risponde il server sulla sua porta? */
export type Sonda = (porta: number) => Promise<boolean>;

/** Quanta memoria della scheda video è occupata adesso, in MB; nulla se non si sa. */
export type LeggiVram = () => Promise<number | undefined>;

export interface OpzioniModelliLocali {
  avvia?: AvviaServer;
  sonda?: Sonda;
  vram?: LeggiVram;
  attesaMs?: number;
  fermoMs?: number;
  /** Ogni quanto si guarda se il server risponde, mentre si carica. */
  passoMs?: number;
  /** Ogni quanto si misura la scheda video, e si guarda che il server risponda ancora. */
  misuraMs?: number;
  /** Quanto si aspetta che il server di prima sia uscito e la sua porta libera, prima di accenderne un altro. */
  chiusuraMs?: number;
  /** Processore e memoria di un processo, per il monitor (ADR 0079); senza, non si dicono. */
  misuraProcesso?: (pid: number) => Promise<{ cpu: number; memoria: number } | undefined>;
  /** Come si chiede al server una sua pagina (metriche, slot), per il monitor. Nei test, una finta. */
  chiediAlServer?: (porta: number, percorso: string, chiave?: string) => Promise<{ stato: number; testo: string } | undefined>;
}

/** Ciò che resta di un server finito male, finché non ne parte un altro: il monitor lo mostra. */
interface FineDelServer {
  istanza: string;
  motivo: string;
  righe?: RigheDelServer;
}

let istanze = 0;

const chiediDavvero = async (porta: number, percorso: string, chiave?: string): Promise<{ stato: number; testo: string } | undefined> => {
  try {
    const risposta = await fetch(`http://127.0.0.1:${porta}${percorso}`, { signal: AbortSignal.timeout(1500), redirect: "error", ...(chiave === undefined ? {} : { headers: { Authorization: `Bearer ${chiave}` } }) });
    if (!risposta.ok || risposta.body === null) {
      await risposta.body?.cancel();
      return { stato: risposta.status, testo: "" };
    }
    const leggi = risposta.body.getReader();
    const utf8 = new TextDecoder();
    let byte = 0;
    let testo = "";
    while (true) {
      const { done, value } = await leggi.read();
      if (done) return { stato: risposta.status, testo: testo + utf8.decode() };
      byte += value.byteLength;
      if (byte > 200_000) {
        await leggi.cancel();
        return undefined;
      }
      testo += utf8.decode(value, { stream: true });
    }
  } catch {
    return undefined;
  }
};

/** Quanto si aspetta che un server spento esca davvero e lasci la sua porta. */
const CHIUSURA_MS = 15_000;

interface ServerAcceso {
  definizione: DefinizioneModelloLocale;
  impegno: Impegno;
  /** Presente se il server è in rete: ascolta dalle altre macchine e vuole questa chiave. */
  chiave?: string;
  /** Il processo, se lo ha acceso Shinka; nulla se era già acceso. */
  processo?: ChildProcess;
  /** Vero se rispondeva già sulla porta quando lo si è cercato: acceso dal proprietario, fuori da Shinka. */
  trovato?: true;
  pronto: Promise<void>;
  utenti: number;
  /** Le cartelle dei progetti che lo stanno usando, una volta per ogni presa. */
  chi: string[];
  spegnimento?: NodeJS.Timeout;
  misura?: NodeJS.Timeout;
  vramPicco?: number;
  spento: boolean;
  /** Cambia a ogni avvio: chi guarda la console ricomincia da capo (ADR 0079). */
  istanza: string;
  /** Le righe che il server ha scritto, ripulite, e ciò che se ne capisce; nulla se non lo ha acceso Shinka. */
  righe?: RigheDelServer;
  /** Com'è andato l'avvio. */
  avvio: "attesa" | "pronto" | "errore";
}

const sondaVera: Sonda = async (porta) => {
  try {
    const risposta = await fetch(`http://127.0.0.1:${porta}/health`, { signal: AbortSignal.timeout(2000) });
    return risposta.ok;
  } catch {
    return false;
  }
};

const avviaVero: AvviaServer = (comando, argomenti, variabili) =>
  spawn(comando, argomenti, {
    env: { ...process.env, ...variabili },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
    // Su Linux il server e ciò che avvia stanno in un gruppo, che si spegne tutto insieme.
    detached: process.platform !== "win32",
  });

/** Dove sta nvidia-smi se il processo del nodo non lo trova da sé: su Windows lo mette lì il driver. */
const NVIDIA_SMI = process.platform === "win32" ? ["nvidia-smi", "C:\\Windows\\System32\\nvidia-smi.exe"] : ["nvidia-smi"];

function leggiDa(programma: string): Promise<number | undefined> {
  return new Promise((risolvi) => {
    execFile(programma, ["--query-gpu=memory.used", "--format=csv,noheader,nounits"], { timeout: 5000, windowsHide: true }, (errore, uscita) => {
      if (errore !== null) return risolvi(undefined);
      const valori = uscita.split(/\r?\n/).map((riga) => Number.parseInt(riga.trim(), 10)).filter((numero) => Number.isFinite(numero));
      risolvi(valori.length === 0 ? undefined : valori.reduce((somma, uno) => somma + uno, 0));
    });
  });
}

const vramVera: LeggiVram = async () => {
  for (const programma of NVIDIA_SMI) {
    const mb = await leggiDa(programma);
    if (mb !== undefined) return mb;
  }
  return undefined;
};

/** Vero se il processo è già uscito. */
function uscito(processo: ChildProcess): boolean {
  return processo.exitCode !== null || processo.signalCode !== null || processo.pid === undefined;
}

/**
 * Spegne un processo con ciò che ha avviato, e si risolve quando è uscito: su Windows taskkill
 * lavora per conto suo, e la porta resta occupata finché il processo non è morto davvero. Al più
 * `tettoMs`, perché un processo che non muore non blocchi per sempre il modello.
 */
function spegniProcesso(processo: ChildProcess, tettoMs: number): Promise<void> {
  if (uscito(processo)) return Promise.resolve();
  const fine = new Promise<void>((fatto) => processo.once("exit", () => fatto()));
  if (process.platform === "win32") {
    execFile("taskkill", ["/pid", String(processo.pid), "/T", "/F"], { windowsHide: true }, () => {});
  } else {
    try {
      process.kill(-(processo.pid ?? 0), "SIGTERM");
    } catch {
      processo.kill("SIGTERM");
    }
    setTimeout(() => {
      if (uscito(processo)) return;
      try {
        process.kill(-(processo.pid ?? 0), "SIGKILL");
      } catch {
        processo.kill("SIGKILL");
      }
    }, Math.min(5000, tettoMs / 2)).unref();
  }
  return Promise.race([fine, new Promise<void>((fatto) => setTimeout(fatto, tettoMs).unref())]);
}

export class ModelliLocali implements FonteModelliLocali {
  readonly #o: OpzioniModelliLocali;
  #accese: { nome: string; definizione: DefinizioneModelloLocale; chiave?: string }[] = [];
  readonly #server = new Map<string, ServerAcceso>();
  /**
   * Gli spegnimenti in corso, per porta: un server nuovo aspetta che quello di prima sulla stessa
   * porta sia uscito, anche se era di un'altra prova o di un altro impegno.
   */
  readonly #chiusure = new Map<number, Promise<void>>();
  /** L'ultimo server finito male di ogni modello, finché non ne parte un altro. */
  readonly #fini = new Map<string, FineDelServer>();

  constructor(opzioni: OpzioniModelliLocali = {}) {
    this.#o = opzioni;
  }

  /** Le estensioni accese qui sono cambiate: si tengono quelle dei modelli locali. Un server di un'estensione tolta si spegne. */
  imposta(estensioni: readonly EstensioneDistribuita[]): void {
    this.#accese = estensioni.flatMap((una) =>
      una.definizione.tipo === "modello-locale" ? [{ nome: una.nome, definizione: una.definizione, ...(una.inRete === undefined ? {} : { chiave: una.inRete.chiave }) }] : [],
    );
    for (const [nome, server] of this.#server) {
      const ancora = this.#accese.find((una) => una.nome === nome);
      if (ancora === undefined || JSON.stringify(ancora.definizione) !== JSON.stringify(server.definizione) || ancora.chiave !== server.chiave) {
        if (server.utenti === 0) this.#spegni(nome);
      }
    }
  }

  /** I modelli locali accesi qui, come voci della scelta del modello. */
  modelli(): ModelloDisponibile[] {
    return this.#accese.map(({ nome, definizione }) => voceDelModello(nome, definizione));
  }

  /**
   * Prende il modello locale scelto da una conversazione, accendendo il server se serve. Il motivo, se
   * non si può: il modello non c'è qui, o il server è acceso con un altro impegno e un'altra
   * conversazione lo sta usando.
   */
  prendi(modello: string, impegno?: Impegno, chi?: string): PresaDelModello | { motivo: string } {
    const nome = estensioneDelModello(modello);
    const acceso = this.#accese.find((una) => una.nome === nome);
    if (nome === undefined || acceso === undefined) {
      return { motivo: `Il modello locale "${nome ?? modello}" non è acceso in questo ambiente: va acceso dall'elenco delle estensioni.` };
    }
    const { definizione, chiave } = acceso;
    const voluto = impegno ?? definizione.impegni[0] ?? "medium";
    if (!definizione.impegni.includes(voluto)) {
      return { motivo: `Il modello locale "${nome}" accetta questi impegni: ${definizione.impegni.join(", ")}.` };
    }
    let server = this.#server.get(nome);
    // Un server che non risponde più, o il cui processo è uscito, non si riusa: se ne accende un altro.
    if (server !== undefined && server.spento) {
      this.#spegni(nome);
      server = undefined;
    }
    if (server !== undefined && (server.impegno !== voluto || JSON.stringify(server.definizione) !== JSON.stringify(definizione) || server.chiave !== chiave)) {
      if (server.trovato === true && JSON.stringify(server.definizione) === JSON.stringify(definizione)) {
        return {
          motivo: `Il server del modello locale "${nome}" lo hai acceso fuori da Shinka, che non lo può riaccendere con un altro impegno: spegnilo, e Shinka lo accenderà con impegno ${voluto}.`,
        };
      }
      if (server.utenti > 0) {
        return { motivo: `Il modello locale "${nome}" è acceso con impegno ${server.impegno} e lo sta usando un'altra conversazione: aspetta che finisca.` };
      }
      this.#spegni(nome);
      server = undefined;
    }
    if (server === undefined) server = this.#accendi(nome, definizione, voluto, chiave);
    const preso = server;
    preso.utenti += 1;
    if (chi !== undefined) preso.chi.push(chi);
    if (preso.spegnimento !== undefined) clearTimeout(preso.spegnimento);
    preso.spegnimento = undefined;
    let lasciato = false;
    return {
      modello: definizione.modello,
      indirizzo: `http://127.0.0.1:${definizione.porta}`,
      porta: definizione.porta,
      ...(preso.chiave === undefined ? {} : { chiave: preso.chiave }),
      contesto: definizione.contesto,
      uscita: definizione.uscita,
      pronto: preso.pronto,
      vramPiccoMb: () => preso.vramPicco,
      lascia: () => {
        if (lasciato) return;
        lasciato = true;
        preso.utenti -= 1;
        if (chi !== undefined) preso.chi.splice(preso.chi.indexOf(chi), 1);
        if (preso.utenti > 0 || preso.spento) return;
        preso.spegnimento = setTimeout(() => {
          if (preso.utenti === 0 && this.#server.get(nome) === preso) this.#spegni(nome);
        }, this.#o.fermoMs ?? MODELLO_LOCALE_FERMO_MS);
        preso.spegnimento.unref();
      },
    };
  }

  /**
   * La prova di un'estensione «modello-locale», prima di accenderla: il server parte, risponde, e
   * dice il suo modello. Poi si spegne, se lo ha acceso la prova.
   */
  async prova(definizione: DefinizioneModelloLocale): Promise<EsitoProva> {
    const nome = `prova-${Date.now()}`;
    const server = this.#accendi(nome, definizione, definizione.impegni[0] ?? "medium");
    try {
      await server.pronto;
      return { riuscita: true, strumenti: [definizione.modello] };
    } catch (errore) {
      return { riuscita: false, motivo: errore instanceof Error ? errore.message : String(errore) };
    } finally {
      this.#spegni(nome);
    }
  }

  /**
   * Chi sta usando i server accesi da Shinka: per il processo di ciascuno, le cartelle dei progetti
   * che lo hanno preso. Un server è di tutto l'ambiente; così la pagina dei processi lo mostra anche
   * nei progetti che lo usano.
   */
  usi(): Map<number, string[]> {
    const usi = new Map<number, string[]>();
    for (const server of this.#server.values()) {
      const pid = server.processo?.pid;
      if (pid === undefined || server.spento || server.chi.length === 0) continue;
      usi.set(pid, [...new Set(server.chi)]);
    }
    return usi;
  }

  /** Spegne tutti i server accesi da Shinka, per esempio quando il nodo si ferma. */
  chiudi(): void {
    for (const nome of [...this.#server.keys()]) this.#spegni(nome);
  }

  /** Vero se quel modello è acceso qui e in rete: allora lo possono prendere anche le conversazioni degli altri ambienti. */
  inRete(modello: string): boolean {
    const nome = estensioneDelModello(modello);
    return this.#accese.some((una) => una.nome === nome && una.chiave !== undefined);
  }

  #accendi(nome: string, definizione: DefinizioneModelloLocale, impegno: Impegno, chiave?: string): ServerAcceso {
    istanze += 1;
    const server: ServerAcceso = {
      definizione,
      impegno,
      pronto: Promise.resolve(),
      utenti: 0,
      chi: [],
      spento: false,
      istanza: `${Date.now().toString(36)}-${istanze}`,
      avvio: "attesa",
      ...(chiave === undefined ? {} : { chiave }),
    };
    this.#fini.delete(nome);
    const prima = this.#chiusure.get(definizione.porta);
    server.pronto = (async () => {
      // Il server di prima va lasciato uscire: finché risponde, quello nuovo lo scambierebbe per uno
      // acceso dal proprietario, e poi resterebbe senza nessuno sulla porta.
      if (prima !== undefined) {
        await prima;
        if (!(await this.#portaLibera(definizione.porta))) {
          throw new Error(`Il server di prima non ha lasciato la porta ${definizione.porta} entro ${Math.round(this.#chiusuraMs / 1000)} secondi: non riparte con l'impegno ${impegno}.`);
        }
      }
      await this.#parti(server);
    })();
    // Chi non aspetta il server non deve vedere il suo rifiuto come un errore non raccolto.
    server.pronto.then(
      () => {
        server.avvio = "pronto";
      },
      () => {
        if (this.#server.get(nome) !== server) return;
        server.avvio = "errore";
        this.#fini.set(nome, { istanza: server.istanza, motivo: "Il server si è fermato o non è diventato pronto durante l’avvio.", ...(server.righe === undefined ? {} : { righe: server.righe }) });
        this.#spegni(nome);
      },
    );
    this.#server.set(nome, server);
    return server;
  }

  async #parti(server: ServerAcceso): Promise<void> {
    const { definizione } = server;
    const sonda = this.#o.sonda ?? sondaVera;
    // Già acceso fuori da Shinka: lo si usa così com'è, con l'impegno con cui è partito.
    if (await sonda(definizione.porta)) {
      server.trovato = true;
      this.#misura(server);
      return;
    }
    const proprio = definizione.argomenti.map((uno) => uno.replaceAll("{impegno}", server.impegno));
    const argomenti = server.chiave === undefined ? proprio : argomentiInRete(proprio, server.chiave);
    let processo: ChildProcess;
    try {
      processo = (this.#o.avvia ?? avviaVero)(definizione.comando, argomenti, definizione.variabili);
    } catch (errore) {
      throw new Error(`Il server del modello non è partito: ${errore instanceof Error ? errore.message : String(errore)}`);
    }
    server.processo = processo;
    const righe = new RigheDelServer(server.chiave === undefined ? [] : [server.chiave]);
    server.righe = righe;
    let uscita = "";
    const tieni = (dati: string, fonte: string): void => {
      uscita = (uscita + dati).slice(-4000);
      righe.aggiungi(dati, fonte);
    };
    processo.stdout?.setEncoding("utf8").on("data", (dati: string) => tieni(dati, "stdout"));
    processo.stderr?.setEncoding("utf8").on("data", (dati: string) => tieni(dati, "stderr"));
    let finito: string | undefined;
    processo.on("error", (errore) => (finito = errore.message));
    processo.on("exit", (codice) => {
      finito ??= `si è fermato (codice ${codice ?? "?"})`;
      // Un server pronto che si ferma da solo, senza che Shinka lo spenga, è un errore da mostrare.
      if (server.avvio === "pronto" && !server.spento) {
        const nome = [...this.#server].find(([, uno]) => uno === server)?.[0];
        if (nome !== undefined) this.#fini.set(nome, { istanza: server.istanza, motivo: `Il server ${finito}.`, righe });
      }
      server.spento = true;
      if (server.misura !== undefined) clearInterval(server.misura);
    });
    const scade = Date.now() + (this.#o.attesaMs ?? ATTESA_MODELLO_LOCALE_MS);
    for (;;) {
      if (finito !== undefined) {
        const righe = uscita.trim().split(/\r?\n/).slice(-6).join("\n");
        throw new Error(`Il server del modello ${finito}.${righe === "" ? "" : `\n${righe}`}`);
      }
      if (await sonda(definizione.porta)) break;
      if (Date.now() > scade) throw new Error(`Il server del modello non ha risposto su 127.0.0.1:${definizione.porta} entro ${Math.round((this.#o.attesaMs ?? ATTESA_MODELLO_LOCALE_MS) / 1000)} secondi.`);
      await new Promise((fatto) => setTimeout(fatto, this.#o.passoMs ?? 1000));
    }
    this.#misura(server);
  }

  #misura(server: ServerAcceso): void {
    const leggi = this.#o.vram ?? vramVera;
    const sonda = this.#o.sonda ?? sondaVera;
    const una = (): void => {
      void leggi().then((mb) => {
        if (mb !== undefined && (server.vramPicco === undefined || mb > server.vramPicco)) server.vramPicco = mb;
      });
      // Uno acceso dal proprietario può spegnersi senza dirlo: allora non vale più.
      if (server.trovato === true) {
        void sonda(server.definizione.porta).then((risponde) => {
          if (!risponde) {
            server.spento = true;
            if (server.misura !== undefined) clearInterval(server.misura);
          }
        });
      }
    };
    una();
    server.misura = setInterval(una, this.#o.misuraMs ?? 5000);
    server.misura.unref();
  }

  #spegni(nome: string): void {
    const server = this.#server.get(nome);
    if (server === undefined) return;
    this.#server.delete(nome);
    server.spento = true;
    if (server.spegnimento !== undefined) clearTimeout(server.spegnimento);
    if (server.misura !== undefined) clearInterval(server.misura);
    if (server.processo !== undefined) {
      const { porta } = server.definizione;
      const chiusura: Promise<void> = spegniProcesso(server.processo, this.#chiusuraMs).finally(() => {
        if (this.#chiusure.get(porta) === chiusura) this.#chiusure.delete(porta);
      });
      this.#chiusure.set(porta, chiusura);
    }
  }

  get #chiusuraMs(): number {
    return this.#o.chiusuraMs ?? CHIUSURA_MS;
  }

  /** Aspetta che sulla porta non risponda più nessuno; falso se dopo il tempo concesso risponde ancora. */
  async #portaLibera(porta: number): Promise<boolean> {
    const sonda = this.#o.sonda ?? sondaVera;
    const scade = Date.now() + this.#chiusuraMs;
    while (await sonda(porta)) {
      if (Date.now() > scade) return false;
      await new Promise((fatto) => setTimeout(fatto, this.#o.passoMs ?? 500));
    }
    return true;
  }

  /**
   * Che cosa fa il server di un modello, per il monitor (ADR 0079): stato, misure, processo e le
   * righe dopo `dopo` dell'istanza `istanza`. Non accende nulla e non tiene acceso nulla: guarda
   * soltanto, e chiede al server le sue pagine solo se è acceso.
   */
  async lettura(nome: string, opzioni: { istanza?: string; dopo?: number } = {}): Promise<LetturaDelModello | undefined> {
    const acceso = this.#accese.find((una) => una.nome === nome);
    const server = this.#server.get(nome);
    const definizione = server?.definizione ?? acceso?.definizione;
    if (definizione === undefined) return undefined;
    const base = { nome, modello: definizione.modello, porta: definizione.porta };
    const dalla = (righe: RigheDelServer | undefined, istanza: string, motivo?: string): LetturaDelModello["console"] => {
      if (righe === undefined) return { disponibile: false, motivo: motivo ?? "Il server non l'ha acceso Shinka: le sue righe non si vedono.", righe: [], ultima: 0 };
      const dopo = opzioni.istanza === istanza ? (opzioni.dopo ?? 0) : 0;
      return { disponibile: true, righe: righe.dopo(dopo), ultima: righe.ultima };
    };
    if (server === undefined || server.spento) {
      const fine = this.#fini.get(nome);
      if (fine !== undefined) {
        return { ...base, stato: "errore", dettaglio: fine.motivo, istanza: fine.istanza, misure: { fonti: [] }, console: dalla(fine.righe, fine.istanza, "Il server non ha scritto nulla.") };
      }
      // Spento per Shinka: se qualcuno risponde sulla porta, è acceso fuori da Shinka.
      if (await (this.#o.sonda ?? sondaVera)(definizione.porta)) {
        const misure = await this.#misureDalServer(definizione.porta, acceso?.chiave);
        return { ...base, stato: misure.occupato ? "elaborazione" : "pronto", esterno: true, misure: misure.misure, ...(misure.mancanti === undefined ? {} : { misureMancanti: misure.mancanti }), console: dalla(undefined, "") };
      }
      return { ...base, stato: acceso === undefined ? "non-acceso" : "spento", misure: { fonti: [] }, console: { disponibile: false, motivo: "Il server è spento: le righe arrivano quando parte.", righe: [], ultima: 0 } };
    }
    const lettura = server.righe?.lettura;
    const pid = server.processo?.pid;
    const processo = pid === undefined ? undefined : await this.#o.misuraProcesso?.(pid).catch(() => undefined);
    const conProcesso = pid === undefined ? {} : { processo: { pid, ...(processo === undefined ? {} : processo) } };
    const console = dalla(server.righe, server.istanza, server.trovato === true ? undefined : "Il processo del server non ha ancora scritto.");
    if (server.avvio === "attesa") {
      return { ...base, stato: "avvio", ...(lettura?.stato === "caricamento" ? { dettaglio: "Carica il modello." } : {}), istanza: server.istanza, misure: { fonti: [] }, ...conProcesso, console };
    }
    const dalServer = await this.#misureDalServer(definizione.porta, server.chiave);
    if (server.spento || this.#server.get(nome) !== server) return this.lettura(nome, opzioni);
    const dalleRighe = lettura?.misure ?? {};
    const misure: MisureDelModello = { ...dalleRighe, ...dalServer.misure, fonti: [...dalServer.misure.fonti, ...(Object.keys(dalleRighe).length > 0 ? ["righe"] : [])] };
    if (misure.contestoMassimo === undefined) misure.contestoMassimo = definizione.contesto;
    let stato: StatoDelModello = "pronto";
    if (lettura?.stato === "prompt" || lettura?.stato === "generazione") stato = lettura.stato;
    else if (dalServer.occupato) stato = "elaborazione";
    if (lettura?.stato === "pronto" && !dalServer.occupato) stato = "pronto";
    return {
      ...base,
      stato,
      ...(server.trovato === true ? { esterno: true as const } : {}),
      istanza: server.istanza,
      misure,
      ...(dalServer.mancanti === undefined ? {} : { misureMancanti: dalServer.mancanti }),
      ...conProcesso,
      console,
    };
  }

  /** Le metriche (con --metrics) e gli slot di llama-server: misure, se lavora, e che cosa manca. */
  async #misureDalServer(porta: number, chiave?: string): Promise<{ misure: MisureDelModello; occupato: boolean; mancanti?: string }> {
    const chiedi = this.#o.chiediAlServer ?? chiediDavvero;
    const [metriche, slot] = await Promise.all([chiedi(porta, "/metrics", chiave), chiedi(porta, "/slots", chiave)]);
    const misure: MisureDelModello = { fonti: [] };
    let occupato = false;
    const mancanti: string[] = [];
    if (metriche?.stato === 200) {
      const lette = misureDaMetriche(metriche.testo);
      if (Object.keys(lette).length > 0) {
        Object.assign(misure, lette);
        misure.fonti.push("metriche");
      } else mancanti.push("il server non espone metriche riconosciute");
      occupato = (misure.richiesteInCorso ?? 0) > 0;
    } else {
      mancanti.push(metriche?.stato === 401 || metriche?.stato === 403 ? "il server richiede l’accesso alle metriche" : metriche?.stato === 501 || metriche?.stato === 404 ? "metriche non esposte (llama-server: --metrics)" : "metriche non disponibili");
    }
    if (slot?.stato === 200) {
      try {
        const letti = JSON.parse(slot.testo) as unknown;
        if (Array.isArray(letti)) {
          // Solo numeri e vero/falso: negli slot ci può essere il testo del prompt, che non esce di qui.
          const elaborano = letti.filter((uno) => typeof uno === "object" && uno !== null && (uno as { is_processing?: unknown }).is_processing === true).length;
          occupato ||= elaborano > 0;
          misure.richiesteInCorso ??= elaborano;
          const contesti = letti.map((uno) => (uno as { n_ctx?: unknown }).n_ctx).filter((valore): valore is number => typeof valore === "number");
          if (contesti.length > 0) misure.contestoMassimo ??= Math.max(...contesti);
          misure.fonti.push("slot");
        }
      } catch {
        // Uno slot che non si legge non toglie le altre misure.
      }
    }
    return { misure, occupato, ...(mancanti.length === 0 ? {} : { mancanti: mancanti.join("; ") }) };
  }

  /** Vero se il server di quel modello è acceso adesso. Per le prove. */
  acceso(nome: string): boolean {
    return this.#server.has(nome);
  }
}

/** Un modello locale come voce della scelta del modello. */
export function voceDelModello(nome: string, definizione: DefinizioneModelloLocale): ModelloDisponibile {
  return {
    valore: valoreDelModelloLocale(nome),
    nome: `${definizione.modello} (locale)`,
    descrizione: `Gira su questa macchina, con ${Math.round(definizione.contesto / 1024)}K token di contesto: si accende quando serve.`,
    impegni: definizione.impegni,
    motore: "claude",
  };
}

/**
 * Gli argomenti di un server in rete (ADR 0053): ascolta da tutte le interfacce e vuole la chiave.
 * L'indirizzo e la chiave scritti nella definizione lasciano il posto a questi.
 */
export function argomentiInRete(argomenti: readonly string[], chiave: string): string[] {
  const restano: string[] = [];
  for (let posto = 0; posto < argomenti.length; posto += 1) {
    const uno = argomenti[posto] ?? "";
    if (uno === "--host" || uno === "--api-key") {
      posto += 1;
      continue;
    }
    if (uno.startsWith("--host=") || uno.startsWith("--api-key=")) continue;
    restano.push(uno);
  }
  return [...restano, "--host", "0.0.0.0", "--api-key", chiave];
}

/**
 * Processore e memoria del server di un modello, dai processi di Shinka (ADR 0079): letti al più
 * ogni tre secondi, perché su Windows leggerli costa.
 */
export function misuraDaiProcessi(processi: { leggi(): Promise<readonly { pid: number; cpu: number; memoria: number }[]> }): (pid: number) => Promise<{ cpu: number; memoria: number } | undefined> {
  let ultimo: { quando: number; elenco: Promise<readonly { pid: number; cpu: number; memoria: number }[]> } | undefined;
  return async (pid) => {
    if (ultimo === undefined || Date.now() - ultimo.quando > 3000) ultimo = { quando: Date.now(), elenco: processi.leggi().catch(() => []) };
    const trovato = (await ultimo.elenco).find((uno) => uno.pid === pid);
    return trovato === undefined ? undefined : { cpu: trovato.cpu, memoria: trovato.memoria };
  };
}
