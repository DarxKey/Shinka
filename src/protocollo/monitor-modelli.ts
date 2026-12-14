/**
 * Il monitor dei modelli locali (ADR 0079): che cosa fa adesso il server di un modello locale, le
 * sue misure e le ultime righe che ha scritto. Lo legge il nodo che ospita il server, solo quando
 * qualcuno guarda, senza accenderlo e senza tenerlo acceso: il centro lo chiede per una
 * conversazione, seguendo il modello che quella ha scelto e chi implementa.
 *
 * Le righe passano da `ripulisciRiga`: niente colori, niente chiavi, e niente righe che possono
 * contenere il testo dei prompt o delle risposte (i log prolissi di llama-server).
 */

/** In che stato è il server, per ciò che si sa. */
export type StatoDelModello =
  /** Il server non è acceso. */
  | "spento"
  /** Il processo è partito e non risponde ancora: sta caricando il modello. */
  | "avvio"
  /** Risponde e non lavora. */
  | "pronto"
  /** Sta leggendo un prompt. */
  | "prompt"
  /** Una richiesta è in corso e la fase non è nota. */
  | "elaborazione"
  /** Sta scrivendo la risposta. */
  | "generazione"
  /** Non è partito, o si è fermato da solo. */
  | "errore"
  /** Il nodo che lo ospita non è collegato. */
  | "nodo-spento"
  /** Il modello non è acceso in quell'ambiente. */
  | "non-acceso";

export const STATI_DEL_MODELLO: readonly StatoDelModello[] = ["spento", "avvio", "pronto", "prompt", "elaborazione", "generazione", "errore", "nodo-spento", "non-acceso"];

/** Una riga della console del server, con il suo numero dentro l'istanza. */
export interface RigaDelServer {
  n: number;
  testo: string;
}

/** Le misure del server, quelle che si sanno: dalle metriche di llama-server, dagli slot o dalle sue righe. */
export interface MisureDelModello {
  contestoUsato?: number;
  contestoMassimo?: number;
  /** Token al secondo nella lettura del prompt, dell'ultima richiesta o della media. */
  promptTokS?: number;
  generazioneTokS?: number;
  richiesteInCorso?: number;
  richiesteInAttesa?: number;
  /** Quanto della lettura del prompt è fatto, da 0 a 1, mentre legge. */
  avanzamento?: number;
  /** Da dove vengono: «metriche», «slot», «righe». */
  fonti: string[];
}

/** Ciò che il nodo dice di un modello locale, quando glielo si chiede. */
export interface LetturaDelModello {
  nome: string;
  modello: string;
  stato: StatoDelModello;
  /** Perché, per gli stati che lo chiedono: l'errore, o che cosa manca. */
  dettaglio?: string;
  /** Vero se il server lo ha acceso il proprietario fuori da Shinka: le sue righe non si vedono. */
  esterno?: true;
  /** Cambia a ogni avvio del server: chi guarda ricomincia la console da capo. */
  istanza?: string;
  porta: number;
  /** Il processo del server, misurato dal nodo: processore in percentuale di un nucleo, memoria residente in byte. */
  processo?: { pid: number; cpu?: number; memoria?: number };
  misure: MisureDelModello;
  /** Perché alcune misure mancano: per esempio llama-server senza --metrics. */
  misureMancanti?: string;
  console: { disponibile: boolean; motivo?: string; righe: RigaDelServer[]; ultima: number };
}

/** Una voce del monitor di una conversazione: il modello che segue, con il suo ruolo e dove gira. */
export interface VoceDelMonitor extends LetturaDelModello {
  ruolo: "conversazione" | "chi-implementa" | "entrambi";
  idAmbiente: string;
  nomeAmbiente: string;
}

export interface MonitorDellaConversazione {
  voci: VoceDelMonitor[];
  /** Perché non c'è nulla da seguire, se è così. */
  nota?: string;
}

/** Quante righe tiene il nodo per ogni server, e quante ne dà al più in una volta. */
export const RIGHE_TENUTE = 400;
export const RIGHE_PER_VOLTA = 150;
const RIGA_MASSIMA = 300;

/** Le sole righe pubblicabili contengono stati noti e numeri, senza valori testuali arbitrari. */
const DIAGNOSTICA_LLAMA = [
  /^load_tensors:\s+loading model tensors(?:, this can take a while\.\.\.)?$/,
  /^main:\s+server is listening on http:\/\/(?:127\.0\.0\.1|0\.0\.0\.0|\[::\]):\d+(?: - starting the main loop)?$/,
  /^(?:main:|srv\s+server_run_i:)\s+model loaded$/,
  /^srv\s+load_model:\s+initializing, n_slots = \d+, n_ctx_slot = \d+, kv_unified = '(?:true|false)'$/,
  /^(?:srv\s+update_slots:\s+)?all slots are idle$/,
  /^slot\s+\w+:\s+id\s+\d+\s+\|\s+task\s+-?\d+\s+\|\s+(?:new prompt, n_ctx_slot = \d+, n_keep = \d+, task\.n_tokens = \d+|prompt processing progress, n_tokens = \d+, batch\.n_tokens = \d+, progress = [\d.]+|prompt done, n_tokens = \d+, batch\.n_tokens = \d+|stop processing: n_tokens = \d+, truncated = [01])$/,
  /^(?:slot\s+print_timing:\s+id\s+\d+\s+\|\s+task\s+-?\d+\s+\|\s+)?(?:prompt )?eval time\s*=\s*[\d.]+\s*ms\s*\/\s*\d+\s*(?:tokens|runs)\s*\(\s*[\d.]+\s*ms per token,\s*[\d.]+\s*tokens per second\)$/,
  /^(?:srv\s+load_model:\s+)?error: failed to (?:load model|open file)$/,
];

/** Lascia passare solo diagnostica di formato noto, anche se il server scrive in modo prolisso. */
export function ripulisciRiga(riga: string, segreti: readonly string[] = []): string | undefined {
  const pulita = riga.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/^\d+(?:\.\d+){3}\s+[DIWE]\s+/, "").trim();
  if (pulita.length > RIGA_MASSIMA || segreti.some((segreto) => segreto !== "" && pulita.includes(segreto))) return undefined;
  return DIAGNOSTICA_LLAMA.some((formato) => formato.test(pulita)) ? pulita : undefined;
}

/** Le misure che si leggono dalle metriche Prometheus di llama-server (con --metrics). */
export function misureDaMetriche(testo: string): Partial<MisureDelModello> {
  const valori = new Map<string, number>();
  for (const riga of testo.split(/\r?\n/)) {
    const trovato = /^llamacpp:([a-z_]+)(?:\{[^}]*\})?\s+([-+0-9.eE]+|NaN)$/.exec(riga.trim());
    if (trovato?.[1] === undefined || trovato[2] === undefined) continue;
    const numero = Number(trovato[2]);
    if (Number.isFinite(numero)) valori.set(trovato[1], numero);
  }
  const misure: Partial<MisureDelModello> = {};
  const metti = (chiave: keyof MisureDelModello, nome: string): void => {
    const valore = valori.get(nome);
    if (valore !== undefined) (misure as Record<string, number>)[chiave] = Math.round(valore * 10) / 10;
  };
  metti("promptTokS", "prompt_tokens_seconds");
  metti("generazioneTokS", "predicted_tokens_seconds");
  metti("richiesteInCorso", "requests_processing");
  metti("richiesteInAttesa", "requests_deferred");
  metti("contestoUsato", "kv_cache_tokens");
  metti("contestoMassimo", "n_ctx");
  return misure;
}

/**
 * Lo stato e le misure che si capiscono dalle righe di llama-server, man mano che arrivano: quando
 * comincia e finisce di leggere un prompt, quanto contesto usa, i token al secondo dell'ultima
 * richiesta. Senza --metrics è la sola fonte.
 */
export class LetturaDelleRighe {
  stato: "caricamento" | "pronto" | "prompt" | "generazione" | undefined;
  misure: Partial<MisureDelModello> = {};

  leggi(riga: string): void {
    let trovato: RegExpExecArray | null;
    if (/^load_tensors:|^srv\s+load_model:/.test(riga)) this.stato ??= "caricamento";
    if (/server is listening|model loaded|all slots are idle/i.test(riga)) {
      this.stato = "pronto";
      delete this.misure.avanzamento;
    }
    if ((trovato = /n_ctx_slot\s*=\s*(\d+).*?task\.n_tokens\s*=\s*(\d+)/.exec(riga)) !== null) {
      this.stato = "prompt";
      this.misure.contestoMassimo = Number(trovato[1]);
      this.misure.contestoUsato = Number(trovato[2]);
    }
    if ((trovato = /prompt processing progress,\s*n_tokens\s*=\s*(\d+).*?progress\s*=\s*([\d.]+)/.exec(riga)) !== null) {
      this.stato = "prompt";
      this.misure.contestoUsato = Number(trovato[1]);
      this.misure.avanzamento = Math.min(1, Number(trovato[2]));
    }
    if ((trovato = /prompt done,\s*n_tokens\s*=\s*(\d+)/.exec(riga)) !== null) {
      this.stato = "generazione";
      this.misure.contestoUsato = Number(trovato[1]);
      delete this.misure.avanzamento;
    }
    if ((trovato = /prompt eval time\s*=\s*[\d.]+\s*ms\s*\/\s*\d+\s*tokens.*?([\d.]+)\s*tokens per second/.exec(riga)) !== null) {
      this.misure.promptTokS = Math.round(Number(trovato[1]) * 10) / 10;
    } else if ((trovato = /(?:^|\s)eval time\s*=\s*[\d.]+\s*ms\s*\/\s*\d+\s*(?:tokens|runs).*?([\d.]+)\s*tokens per second/.exec(riga)) !== null) {
      this.misure.generazioneTokS = Math.round(Number(trovato[1]) * 10) / 10;
    }
    if ((trovato = /stop processing:\s*n_tokens\s*=\s*(\d+)/.exec(riga)) !== null) {
      this.stato = "pronto";
      this.misure.contestoUsato = Number(trovato[1]);
      delete this.misure.avanzamento;
    }
  }
}

/** Il buffer delle righe di un server: le ultime `RIGHE_TENUTE`, numerate, già ripulite e lette. */
export class RigheDelServer {
  readonly #righe: RigaDelServer[] = [];
  readonly #segreti: string[];
  readonly lettura = new LetturaDelleRighe();
  readonly #resti = new Map<string, string>();
  #ultima = 0;

  constructor(segreti: readonly string[] = []) {
    this.#segreti = [...segreti];
  }

  get ultima(): number {
    return this.#ultima;
  }

  /** Un pezzo di ciò che il server ha scritto, su stdout o stderr. */
  aggiungi(pezzo: string, fonte = "stderr"): void {
    const tutto = (this.#resti.get(fonte) ?? "") + pezzo;
    const righe = tutto.split(/\r?\n|\r/);
    const resto = righe.pop() ?? "";
    this.#resti.set(fonte, resto.length > 4000 ? "\x00" : resto);
    for (const riga of righe) {
      const pulita = ripulisciRiga(riga, this.#segreti);
      if (pulita === undefined) continue;
      this.lettura.leggi(pulita);
      this.#ultima += 1;
      this.#righe.push({ n: this.#ultima, testo: pulita });
      if (this.#righe.length > RIGHE_TENUTE) this.#righe.shift();
    }
  }

  /** Le righe dopo la numero `dopo`, al più `RIGHE_PER_VOLTA`: le ultime. */
  dopo(dopo: number): RigaDelServer[] {
    return this.#righe.filter((riga) => riga.n > dopo).slice(-RIGHE_PER_VOLTA);
  }
}

function numero(valore: unknown): number | undefined {
  return typeof valore === "number" && Number.isFinite(valore) ? valore : undefined;
}

/** Una lettura arrivata da un nodo, controllata campo per campo. */
export function leggiLetturaDelModello(valore: unknown): LetturaDelModello | undefined {
  if (typeof valore !== "object" || valore === null) return undefined;
  const campi = valore as Record<string, unknown>;
  if (typeof campi.nome !== "string" || typeof campi.modello !== "string" || !STATI_DEL_MODELLO.includes(campi.stato as StatoDelModello)) return undefined;
  const porta = numero(campi.porta);
  const console = (typeof campi.console === "object" && campi.console !== null ? campi.console : {}) as Record<string, unknown>;
  if (porta === undefined) return undefined;
  const righe = (Array.isArray(console.righe) ? console.righe : [])
    .slice(-RIGHE_PER_VOLTA)
    .flatMap((riga: unknown): RigaDelServer[] => {
      const voce = (typeof riga === "object" && riga !== null ? riga : {}) as Record<string, unknown>;
      const n = numero(voce.n);
      return n === undefined || typeof voce.testo !== "string" ? [] : [{ n, testo: voce.testo.slice(0, RIGA_MASSIMA) }];
    });
  const misureLette = (typeof campi.misure === "object" && campi.misure !== null ? campi.misure : {}) as Record<string, unknown>;
  const misure: MisureDelModello = { fonti: Array.isArray(misureLette.fonti) ? misureLette.fonti.filter((fonte): fonte is string => typeof fonte === "string").slice(0, 5) : [] };
  for (const chiave of ["contestoUsato", "contestoMassimo", "promptTokS", "generazioneTokS", "richiesteInCorso", "richiesteInAttesa", "avanzamento"] as const) {
    const letto = numero(misureLette[chiave]);
    if (letto !== undefined) misure[chiave] = letto;
  }
  const processoLetto = (typeof campi.processo === "object" && campi.processo !== null ? campi.processo : undefined) as Record<string, unknown> | undefined;
  const pid = numero(processoLetto?.pid);
  const breve = (testo: unknown, massimo: number): string | undefined => (typeof testo === "string" ? testo.slice(0, massimo) : undefined);
  const dettaglio = breve(campi.dettaglio, 1000);
  const istanza = breve(campi.istanza, 80);
  const mancanti = breve(campi.misureMancanti, 400);
  const motivo = breve(console.motivo, 400);
  const cpu = numero(processoLetto?.cpu);
  const memoria = numero(processoLetto?.memoria);
  return {
    nome: campi.nome.slice(0, 100),
    modello: campi.modello.slice(0, 200),
    stato: campi.stato as StatoDelModello,
    porta,
    misure,
    console: { disponibile: console.disponibile === true, righe, ultima: numero(console.ultima) ?? 0, ...(motivo === undefined ? {} : { motivo }) },
    ...(dettaglio === undefined ? {} : { dettaglio }),
    ...(campi.esterno === true ? { esterno: true as const } : {}),
    ...(istanza === undefined ? {} : { istanza }),
    ...(mancanti === undefined ? {} : { misureMancanti: mancanti }),
    ...(pid === undefined ? {} : { processo: { pid, ...(cpu === undefined ? {} : { cpu }), ...(memoria === undefined ? {} : { memoria }) } }),
  };
}
