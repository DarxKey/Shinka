/**
 * La lettura di Reddit (ADR 0069). Reddit non lascia leggere i thread senza un account a nessun
 * programma: né agli strumenti web né al browser del gateway, e l'estensione Claude in Chrome lo
 * rifiuta. Li legge un Chrome a parte sul PC del proprietario, con un profilo suo in cui il
 * proprietario è entrato in Reddit una volta, guidato dal nodo: qui ciò che centro e nodo si dicono.
 */

const HOST_REDDIT = /^(?:(?:www|old|new|np|m)\.)?reddit\.com$/;
const PERCORSO_THREAD = /^\/(?:r\/\w+\/|user\/[\w-]+\/)?comments\/[a-z0-9]+(?:\/|$)/i;
const PERCORSO_CONDIVISO = /^\/r\/\w+\/s\/[A-Za-z0-9]+\/?$/;

/** Il link a un thread Reddit, anche di condivisione; nulla per tutto il resto. */
export function linkReddit(testo: string): URL | undefined {
  try {
    const url = new URL(testo.trim());
    if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.port !== "") return undefined;
    if (url.hostname === "redd.it" && /^\/[a-z0-9]+\/?$/i.test(url.pathname)) return url;
    if (HOST_REDDIT.test(url.hostname) && (PERCORSO_THREAD.test(url.pathname) || PERCORSO_CONDIVISO.test(url.pathname))) return url;
  } catch {
    // Non è un indirizzo.
  }
  return undefined;
}

/** Vero se la pagina sta su Reddit: dove il lettore si ferma se un link lo porta altrove. */
export function suReddit(indirizzo: string): boolean {
  try {
    const url = new URL(indirizzo);
    return url.protocol === "https:" && (HOST_REDDIT.test(url.hostname) || url.hostname === "redd.it");
  } catch {
    return false;
  }
}

export interface CommentoReddit {
  autore: string;
  /** 0 per una risposta al post, 1 per una risposta a quella, e così via. */
  livello: number;
  punti?: number;
  testo: string;
}

export type EsitoLetturaReddit =
  | {
      esito: "letto";
      /** Dove è arrivata la pagina: il thread, anche per un link di condivisione. */
      url: string;
      titolo: string;
      comunita?: string;
      autore?: string;
      punti?: number;
      /** Quanti commenti dice Reddit. */
      numeroCommenti?: number;
      corpo: string;
      commenti: CommentoReddit[];
      /** Vero se mancano commenti rispetto a quelli che dice Reddit, o se il testo è stato tagliato. */
      parziale: boolean;
    }
  /** Reddit chiede di entrare o una verifica: la finestra è aperta sul PC, e tocca al proprietario. */
  | { esito: "serve-il-proprietario"; motivo: string }
  /** Il thread non si legge con quell'account: rimosso, comunità privata o bandita, inesistente. */
  | { esito: "non-accessibile"; motivo: string }
  /** Qualcosa non è andato: Chrome non parte, la pagina non carica. */
  | { esito: "guasto"; motivo: string };

/** Quanto può durare una lettura, con le risposte da aprire. */
export const DURATA_LETTURA_REDDIT_MS = 120_000;

const breve = (valore: unknown, massimo: number): string | undefined => (typeof valore === "string" ? valore.slice(0, massimo) : undefined);
const numero = (valore: unknown): number | undefined => (typeof valore === "number" && Number.isFinite(valore) ? valore : undefined);

/** Un esito come lo manda un nodo, controllato campo per campo. */
export function leggiEsitoReddit(valore: unknown): EsitoLetturaReddit | undefined {
  if (typeof valore !== "object" || valore === null) return undefined;
  const campi = valore as Record<string, unknown>;
  if (campi.esito === "serve-il-proprietario" || campi.esito === "non-accessibile" || campi.esito === "guasto") {
    const motivo = breve(campi.motivo, 1000);
    return motivo === undefined ? undefined : { esito: campi.esito, motivo };
  }
  if (campi.esito !== "letto") return undefined;
  const url = breve(campi.url, 2000);
  const titolo = breve(campi.titolo, 500);
  const corpo = breve(campi.corpo, 40_000);
  if (url === undefined || titolo === undefined || corpo === undefined || !Array.isArray(campi.commenti)) return undefined;
  const commenti = campi.commenti.slice(0, 1000).flatMap((uno): CommentoReddit[] => {
    if (typeof uno !== "object" || uno === null) return [];
    const c = uno as Record<string, unknown>;
    const autore = breve(c.autore, 100);
    const testo = breve(c.testo, 10_000);
    const livello = numero(c.livello);
    if (autore === undefined || testo === undefined || livello === undefined) return [];
    const punti = numero(c.punti);
    return [{ autore, livello: Math.max(0, Math.min(20, Math.round(livello))), testo, ...(punti === undefined ? {} : { punti }) }];
  });
  const comunita = breve(campi.comunita, 100);
  const autore = breve(campi.autore, 100);
  const punti = numero(campi.punti);
  const numeroCommenti = numero(campi.numeroCommenti);
  return {
    esito: "letto",
    url,
    titolo,
    corpo,
    commenti,
    parziale: campi.parziale === true,
    ...(comunita === undefined ? {} : { comunita }),
    ...(autore === undefined ? {} : { autore }),
    ...(punti === undefined ? {} : { punti }),
    ...(numeroCommenti === undefined ? {} : { numeroCommenti }),
  };
}

/** Quanto testo dei commenti torna a Claude, al massimo. */
const COMMENTI_MASSIMI = 40_000;

/** Il thread letto in parole, per Claude: il link dato, il post, i commenti rientrati per livello. */
export function threadInParole(link: string, ambiente: string, letto: Extract<EsitoLetturaReddit, { esito: "letto" }>, conCommenti: boolean): string {
  const dettagli = [
    letto.comunita === undefined ? undefined : `r/${letto.comunita}`,
    letto.autore === undefined ? undefined : `u/${letto.autore}`,
    letto.punti === undefined ? undefined : `${letto.punti} punti`,
    letto.numeroCommenti === undefined ? undefined : `${letto.numeroCommenti} commenti`,
  ].filter((voce) => voce !== undefined);
  const righe = [`Link originale: ${link}`, `Letto nel Chrome di Shinka su «${ambiente}»: ${letto.url}`, "", `# ${letto.titolo}`, dettagli.join(" · "), "", letto.corpo || "(il post non ha testo)"];
  let parziale = letto.parziale;
  if (conCommenti) {
    const parti: string[] = [];
    let lunghezza = 0;
    for (const commento of letto.commenti) {
      const riga = `${"  ".repeat(commento.livello)}- u/${commento.autore}${commento.punti === undefined ? "" : ` (${commento.punti})`}: ${commento.testo.replace(/\s*\n\s*/g, " ")}`;
      if (lunghezza + riga.length > COMMENTI_MASSIMI) {
        parziale = true;
        break;
      }
      parti.push(riga);
      lunghezza += riga.length;
    }
    righe.push("", `## Commenti: letti ${parti.length}${letto.numeroCommenti === undefined ? "" : ` di ${letto.numeroCommenti}`}`, ...parti);
  } else if ((letto.numeroCommenti ?? 0) > 0) {
    righe.push("", "(Commenti non chiesti: si leggono con commenti: true.)");
  }
  if (parziale) righe.push("", "Lettura parziale: Reddit non ha mostrato tutto, o il testo è stato tagliato. Dillo al proprietario.");
  return righe.join("\n");
}
