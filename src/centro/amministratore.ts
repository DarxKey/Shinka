/**
 * La modalità amministratore di un nodo Windows (ADR 0067), dalla pagina degli ambienti: il centro
 * la chiede al nodo, che sul PC fa comparire la conferma di Windows (UAC) e, se il proprietario la
 * dà, prepara l'avvio come amministratore e riparte. Si aspetta la risposta più a lungo del solito:
 * dall'altra parte qualcuno deve cliccare.
 */

import { randomUUID } from "node:crypto";
import type { RegistroAmbienti } from "./ambienti.ts";

/** Quanto si aspetta il nodo: il tempo di andare al PC e rispondere a Windows. */
const ATTESA_MS = 3 * 60_000;

export type EsitoAmministratore = { attivo: boolean; riparte: boolean } | { motivo: string };

export class AmministratoreNegliAmbienti {
  readonly #ambienti: Pick<RegistroAmbienti, "stato" | "inviaAlNodo" | "iscriviRiferiti" | "iscriviScollegamenti" | "segnaAmministratore">;
  readonly #attesaMs: number;
  readonly #inAttesa = new Map<string, { idAmbiente: string; risolvi: (esito: EsitoAmministratore) => void; scadenza: NodeJS.Timeout }>();

  constructor(ambienti: Pick<RegistroAmbienti, "stato" | "inviaAlNodo" | "iscriviRiferiti" | "iscriviScollegamenti" | "segnaAmministratore">, attesaMs: number = ATTESA_MS) {
    this.#ambienti = ambienti;
    this.#attesaMs = attesaMs;
    ambienti.iscriviRiferiti((idNodo, messaggio) => {
      if (messaggio.tipo !== "amministratore-esito") return;
      const attesa = this.#inAttesa.get(messaggio.idRichiesta);
      if (attesa === undefined || attesa.idAmbiente !== idNodo) return;
      this.#inAttesa.delete(messaggio.idRichiesta);
      clearTimeout(attesa.scadenza);
      if (messaggio.attivo !== undefined) {
        ambienti.segnaAmministratore(idNodo, messaggio.attivo);
        attesa.risolvi({ attivo: messaggio.attivo, riparte: messaggio.riparte === true });
      } else {
        attesa.risolvi({ motivo: messaggio.motivo ?? "Il nodo non ha detto com'è andata." });
      }
    });
    ambienti.iscriviScollegamenti((idNodo) => {
      for (const [id, attesa] of this.#inAttesa) {
        if (attesa.idAmbiente !== idNodo) continue;
        this.#inAttesa.delete(id);
        clearTimeout(attesa.scadenza);
        attesa.risolvi({ motivo: "Il nodo si è scollegato prima di rispondere." });
      }
    });
  }

  /** Chiede al nodo di partire come amministratore, o di tornare utente normale. */
  imposta(idAmbiente: string, attivo: boolean): Promise<EsitoAmministratore> {
    const ambiente = this.#ambienti.stato().ambienti.find((uno) => uno.id === idAmbiente);
    if (ambiente === undefined) return Promise.resolve({ motivo: "Ambiente non trovato." });
    if (!ambiente.attivo) return Promise.resolve({ motivo: "L'ambiente è spento: si cambia quando il nodo è collegato." });
    if (ambiente.amministratore === undefined) {
      return Promise.resolve({ motivo: "Questo nodo non lo sa fare: vale per i nodi Windows installati con il comando di una riga, alla versione di oggi." });
    }
    return new Promise((risolvi) => {
      const idRichiesta = randomUUID();
      const scadenza = setTimeout(() => {
        this.#inAttesa.delete(idRichiesta);
        risolvi({ motivo: "Nessuno ha risposto alla conferma di Windows in tempo: sul PC non è cambiato nulla." });
      }, this.#attesaMs);
      scadenza.unref();
      this.#inAttesa.set(idRichiesta, { idAmbiente, risolvi, scadenza });
      if (!this.#ambienti.inviaAlNodo(idAmbiente, { tipo: "amministratore", idRichiesta, attivo })) {
        clearTimeout(scadenza);
        this.#inAttesa.delete(idRichiesta);
        risolvi({ motivo: "L'ambiente è spento." });
      }
    });
  }
}
