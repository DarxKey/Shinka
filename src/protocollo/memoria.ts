/** La memoria: preferenze e fatti sul proprietario che valgono in ogni conversazione. */

/** Una voce è una frase sola: più lunga di così non è una preferenza, è un documento. */
export const VOCE_MEMORIA_MASSIMA = 400;

/** Oltre questo numero la memoria costerebbe troppo a ogni conversazione che la riceve. */
export const VOCI_MEMORIA_MASSIME = 120;

export interface VoceMemoria {
  id: string;
  testo: string;
  /** Il giorno in cui è stata annotata o corretta l'ultima volta, come AAAA-MM-GG. */
  annotataIl: string;
}

export interface StatoMemoria {
  voci: VoceMemoria[];
}

/** Come comincia la memoria data a una conversazione, e l'avviso che è vuota. */
export const INIZIO_MEMORIA = "[Shinka] Memoria del proprietario:";
export const MEMORIA_VUOTA = "[Shinka] La memoria del proprietario ora è vuota";

/** Vero se il testo è la memoria data a una conversazione, o l'avviso che è vuota. */
export function eLaMemoria(testo: string): boolean {
  return testo.startsWith(INIZIO_MEMORIA) || testo.startsWith(MEMORIA_VUOTA);
}

/**
 * Un messaggio senza le memorie che Shinka vi aveva unito: i motori senza messaggi silenziosi la
 * ricevono attaccata al messaggio successivo, separata da una riga vuota. La memoria non ha righe
 * vuote dentro: ogni voce è una frase sola.
 */
export function senzaLaMemoria(testo: string): string {
  return testo
    .split("\n\n")
    .filter((parte) => !eLaMemoria(parte.trimStart()))
    .join("\n\n")
    .trim();
}
