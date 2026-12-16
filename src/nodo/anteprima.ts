/**
 * Il tramite dell'anteprima in un ambiente: riceve dal centro le richieste del browser del
 * proprietario e le fa all'applicazione che ascolta su `localhost`, riferendo la risposta
 * man mano che arriva. Fa lo stesso con i WebSocket che l'applicazione apre verso il suo server.
 *
 * Per l'applicazione raggiunge `localhost` di questa macchina, sulla porta indicata dal centro; per
 * il browser del progetto (ADR 0085) il sito che il proprietario ha scritto, raggiunto da qui. I
 * certificati fatti in casa si accettano solo per gli indirizzi della rete locale.
 */

import { request as richiestaHttp, type IncomingMessage } from "node:http";
import { request as richiestaHttps } from "node:https";
import { isIP } from "node:net";
import {
  eLocale,
  origineLocale,
  PEZZO_ANTEPRIMA,
  portaDi,
  type ComandoAnteprima,
  type Intestazioni,
  type PortaAnteprima,
  type RiferitoAnteprima,
} from "../protocollo/anteprima.ts";

/** Intestazioni che riguardano un singolo collegamento, o che qui si ricalcolano. */
const NON_INOLTRATE = new Set([
  "host",
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "content-length",
  "accept-encoding",
  "expect",
]);

/** Intestazioni del singolo collegamento: il centro manda il corpo a pezzi, con le sue. */
const NON_RIFERITE = new Set(["connection", "keep-alive", "transfer-encoding", "content-length"]);

export class TramiteAnteprima implements PortaAnteprima {
  readonly #riferisci: (messaggio: RiferitoAnteprima) => void;
  readonly #richieste = new Map<string, AbortController>();
  readonly #canali = new Map<string, WebSocket>();

  constructor(riferisci: (messaggio: RiferitoAnteprima) => void) {
    this.#riferisci = riferisci;
  }

  esegui(comando: ComandoAnteprima): void {
    switch (comando.tipo) {
      case "anteprima-richiesta":
        void this.#richiedi(comando);
        return;
      case "anteprima-annulla":
        this.#richieste.get(comando.idRichiesta)?.abort();
        return;
      case "anteprima-ws-apri":
        this.#apriCanale(comando);
        return;
      case "anteprima-ws-manda": {
        const socket = this.#canali.get(comando.idCanale);
        if (socket === undefined || socket.readyState !== WebSocket.OPEN) return;
        if (comando.testo !== undefined) socket.send(comando.testo);
        else if (comando.binario !== undefined) socket.send(Buffer.from(comando.binario, "base64"));
        return;
      }
      case "anteprima-ws-chiudi":
        this.#chiudiCanale(comando.idCanale);
        return;
    }
  }

  /** Il centro non c'è più: nessuno aspetta le risposte. */
  chiudiTutto(): void {
    for (const annulla of this.#richieste.values()) annulla.abort();
    this.#richieste.clear();
    for (const idCanale of [...this.#canali.keys()]) this.#chiudiCanale(idCanale);
  }

  async #richiedi(comando: Extract<ComandoAnteprima, { tipo: "anteprima-richiesta" }>): Promise<void> {
    const { idRichiesta } = comando;
    const origine = comando.origine ?? origineLocale(comando.porta);
    const annulla = new AbortController();
    this.#richieste.set(idRichiesta, annulla);
    try {
      const risposta = await chiedi(origine, comando, annulla.signal);
      this.#riferisci({
        tipo: "anteprima-inizio",
        idRichiesta,
        stato: risposta.statusCode ?? 502,
        intestazioni: perIlBrowser(risposta.rawHeaders, origine),
      });
      for await (const pezzo of risposta as AsyncIterable<Buffer>) {
        for (let da = 0; da < pezzo.length; da += PEZZO_ANTEPRIMA) {
          const dati = pezzo.subarray(da, Math.min(pezzo.length, da + PEZZO_ANTEPRIMA));
          this.#riferisci({ tipo: "anteprima-pezzo", idRichiesta, dati: dati.toString("base64") });
        }
      }
      this.#riferisci({ tipo: "anteprima-fine", idRichiesta });
    } catch (errore) {
      if (!annulla.signal.aborted) {
        this.#riferisci({ tipo: "anteprima-errore", idRichiesta, motivo: motivoDi(errore, origine) });
      }
    } finally {
      this.#richieste.delete(idRichiesta);
    }
  }

  #apriCanale(comando: Extract<ComandoAnteprima, { tipo: "anteprima-ws-apri" }>): void {
    const { idCanale } = comando;
    let socket: WebSocket;
    try {
      const origine = comando.origine ?? origineLocale(comando.porta);
      socket = new WebSocket(`${origine.replace(/^http/, "ws")}${comando.percorso}`, comando.protocolli);
    } catch {
      this.#riferisci({ tipo: "anteprima-ws-chiuso", idCanale });
      return;
    }
    socket.binaryType = "arraybuffer";
    this.#canali.set(idCanale, socket);
    socket.addEventListener("open", () => {
      this.#riferisci({ tipo: "anteprima-ws-aperto", idCanale, protocollo: socket.protocol });
    });
    socket.addEventListener("message", (evento: MessageEvent) => {
      const dato: unknown = evento.data;
      if (typeof dato === "string") this.#riferisci({ tipo: "anteprima-ws-arrivo", idCanale, testo: dato });
      else if (dato instanceof ArrayBuffer) {
        this.#riferisci({ tipo: "anteprima-ws-arrivo", idCanale, binario: Buffer.from(dato).toString("base64") });
      }
    });
    const finito = (): void => {
      if (this.#canali.get(idCanale) !== socket) return;
      this.#canali.delete(idCanale);
      this.#riferisci({ tipo: "anteprima-ws-chiuso", idCanale });
    };
    socket.addEventListener("close", finito);
    // Un errore è seguito dalla chiusura; se il collegamento non si è mai aperto, la si dice subito.
    socket.addEventListener("error", finito);
  }

  #chiudiCanale(idCanale: string): void {
    const socket = this.#canali.get(idCanale);
    if (socket === undefined) return;
    this.#canali.delete(idCanale);
    try {
      socket.close();
    } catch {
      // Già chiuso.
    }
  }
}

/** Le intestazioni del browser come le deve vedere l'applicazione: per lei chi chiama è `localhost`. */
export function perLApplicazione(intestazioni: Intestazioni, origine: string): Intestazioni {
  const inoltrate: Intestazioni = [];
  for (const [nome, valore] of intestazioni) {
    const minuscolo = nome.toLowerCase();
    if (NON_INOLTRATE.has(minuscolo)) continue;
    if (minuscolo === "origin") inoltrate.push([nome, origine]);
    else if (minuscolo === "referer") inoltrate.push([nome, conOrigine(valore, origine)]);
    else inoltrate.push([nome, valore]);
  }
  return inoltrate;
}

function conOrigine(indirizzo: string, origine: string): string {
  try {
    const letto = new URL(indirizzo);
    return origine + letto.pathname + letto.search;
  } catch {
    return origine + "/";
  }
}

/**
 * Fa la richiesta all'origine e restituisce la risposta appena cominciata. Come un browser non
 * segue i rinvii, e il corpo arriva com'è: se il sito lo comprime, lo decomprime il browser.
 */
function chiedi(
  origine: string,
  comando: Extract<ComandoAnteprima, { tipo: "anteprima-richiesta" }>,
  segnale: AbortSignal,
): Promise<IncomingMessage> {
  // L'origine più il percorso, scritti di seguito: un percorso come //altro.sito non cambia sito.
  const indirizzo = new URL(origine + comando.percorso);
  const sicuro = indirizzo.protocol === "https:";
  const conCorpo = comando.metodo !== "GET" && comando.metodo !== "HEAD" && comando.corpo !== undefined;
  return new Promise((risolvi, rifiuta) => {
    const richiesta = (sicuro ? richiestaHttps : richiestaHttp)(indirizzo, {
      method: comando.metodo,
      // Scritte come coppie, Node non aggiunge da sé il nome del sito.
      headers: [["host", indirizzo.host], ...perLApplicazione(comando.intestazioni, origine)].flat(),
      signal: segnale,
      // Un apparecchio di casa ha spesso un certificato fatto da sé: lì il proprietario lo accetta
      // come farebbe nel suo browser. Un sito fuori dalla rete locale deve averne uno valido.
      ...(sicuro ? { rejectUnauthorized: !inReteLocale(indirizzo.hostname) } : {}),
    });
    richiesta.on("response", risolvi);
    richiesta.on("error", rifiuta);
    richiesta.end(conCorpo ? Buffer.from(comando.corpo ?? "", "base64") : undefined);
  });
}

/** Vero per un nome o un indirizzo della rete locale: privato, di questa macchina, o senza dominio. */
export function inReteLocale(host: string): boolean {
  const nome = host.replace(/^\[|\]$/g, "").toLowerCase();
  const versione = isIP(nome);
  if (versione === 4) {
    const [a = 0, b = 0] = nome.split(".").map(Number);
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
  }
  if (versione === 6) return nome === "::1" || /^f[cd]/.test(nome) || /^fe[89ab]/.test(nome);
  return !nome.includes(".") || /\.(lan|local|localdomain|home|home\.arpa|internal)$/.test(nome);
}

/** Le intestazioni della risposta come le deve vedere il browser, che sta parlando con il centro. */
export function perIlBrowser(grezze: readonly string[], origine: string): Intestazioni {
  const riferite: Intestazioni = [];
  // Come arrivano: ogni cookie ha la sua riga, e messi insieme non si leggerebbero più.
  for (let posizione = 0; posizione + 1 < grezze.length; posizione += 2) {
    const nome = grezze[posizione] ?? "";
    const valore = grezze[posizione + 1] ?? "";
    if (NON_RIFERITE.has(nome.toLowerCase())) continue;
    riferite.push([nome, nome.toLowerCase() === "location" ? senzaOrigine(valore, origine) : valore]);
  }
  return riferite;
}

/**
 * Un rinvio verso lo stesso sito diventa un percorso: per il browser il sito sta al centro. Per
 * l'applicazione su `localhost` valgono anche gli altri nomi con cui la macchina chiama se stessa.
 */
export function senzaOrigine(indirizzo: string, origine: string): string {
  let letto: URL;
  try {
    // Solo un indirizzo intero: un percorso resta com'è.
    if (!/^[a-z][a-z0-9+.-]*:/i.test(indirizzo)) return indirizzo;
    letto = new URL(indirizzo);
  } catch {
    return indirizzo;
  }
  const atteso = new URL(origine);
  const stesso =
    letto.origin === atteso.origin ||
    (eLocale(origine) && eLocale(letto.origin) && letto.protocol === atteso.protocol && letto.port === atteso.port);
  return stesso ? `${letto.pathname}${letto.search}${letto.hash}` : indirizzo;
}

function codiceDi(errore: unknown): string | undefined {
  if (typeof errore !== "object" || errore === null) return undefined;
  const campi = errore as { code?: unknown; cause?: unknown; errors?: unknown };
  if (typeof campi.code === "string") return campi.code;
  if (Array.isArray(campi.errors)) {
    for (const interno of campi.errors as unknown[]) {
      const codice = codiceDi(interno);
      if (codice !== undefined) return codice;
    }
  }
  return codiceDi(campi.cause);
}

function motivoDi(errore: unknown, origine: string): string {
  const codice = codiceDi(errore);
  const locale = eLocale(origine);
  const sito = new URL(origine).host;
  if (codice === "ECONNREFUSED") return locale ? `Sulla porta ${portaDi(origine)} di questo ambiente non risponde nulla.` : `${sito} rifiuta il collegamento da questo ambiente.`;
  if (codice === "ECONNRESET" || codice === "UND_ERR_SOCKET") {
    return locale ? `L'applicazione sulla porta ${portaDi(origine)} ha chiuso il collegamento.` : `${sito} ha chiuso il collegamento.`;
  }
  if (codice === "ENOTFOUND" || codice === "EAI_AGAIN") return `Da questo ambiente il nome ${new URL(origine).hostname} non si trova.`;
  if (codice === "ETIMEDOUT" || codice === "EHOSTUNREACH" || codice === "ENETUNREACH") return `Da questo ambiente ${sito} non si raggiunge.`;
  if (codice !== undefined && /CERT|SELF_SIGNED|UNABLE_TO_VERIFY/.test(codice)) {
    return `Il certificato di ${sito} non è valido. Fuori dalla rete locale il browser del progetto non accetta certificati non validi.`;
  }
  const dettaglio = errore instanceof Error ? errore.message : String(errore);
  return locale ? `La richiesta alla porta ${portaDi(origine)} non è riuscita: ${dettaglio}` : `La richiesta a ${sito} non è riuscita: ${dettaglio}`;
}
