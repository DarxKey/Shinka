/**
 * Le estensioni che in una conversazione non sono partite (ADR 0087): il vault era chiuso, un server
 * non ha risposto in tempo o è caduto all'avvio. Il motore lo dice, e al prossimo messaggio del
 * proprietario il motore comune fa ripartire il processo, che le riprova; quando partono lo dice.
 * Vale per ogni motore: ognuno riferisce qui com'è andato ogni avvio.
 */

import type { EventoConversazione } from "../protocollo/eventi.ts";

/** Un'estensione che non è partita; il nome vuoto vale per tutte. */
export interface NonPartita {
  nome: string;
  motivo: string;
}

export class EstensioniMancanti {
  readonly #alEvento: (evento: EventoConversazione) => void;
  /** Il motivo di ognuna, com'è stato detto l'ultima volta. */
  readonly #mancanti = new Map<string, string>();

  constructor(alEvento: (evento: EventoConversazione) => void) {
    this.#alEvento = alEvento;
  }

  /** Vero se qualcosa manca: il prossimo messaggio va mandato a un processo nuovo. */
  get daRiprovare(): boolean {
    return this.#mancanti.size > 0;
  }

  /**
   * Com'è andato un avvio delle estensioni. Dice una volta sola ciò che non è partito per lo stesso
   * motivo, e dice quando torna ciò che prima mancava.
   */
  esito(nonPartite: readonly NonPartita[]): void {
    const prima = new Map(this.#mancanti);
    this.#mancanti.clear();
    for (const { nome, motivo } of nonPartite) {
      this.#mancanti.set(nome, motivo);
      if (prima.get(nome) === motivo) continue;
      const cosa = nome === "" ? "Le estensioni non sono partite" : `L'estensione "${nome}" non è partita`;
      this.#alEvento({ tipo: "errore", messaggio: `${cosa} in questa conversazione: ${motivo.trim().replace(/\.+$/, "")}. Riprovo con il prossimo messaggio.` });
    }
    const tornate = [...prima.keys()].filter((nome) => !this.#mancanti.has(nome));
    if (tornate.length === 0) return;
    const nomi = tornate.filter((nome) => nome !== "").map((nome) => `"${nome}"`);
    this.#alEvento({
      tipo: "nota",
      testo:
        nomi.length === 0
          ? "Le estensioni ora sono attive in questa conversazione."
          : nomi.length === 1
            ? `L'estensione ${nomi[0]} ora è attiva in questa conversazione.`
            : `Le estensioni ${nomi.join(", ")} ora sono attive in questa conversazione.`,
    });
  }
}
