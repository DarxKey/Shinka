/**
 * Leggere un thread Reddit (ADR 0069): il centro sceglie il PC con il lettore, gli chiede la lettura
 * e aspetta. La usano la Home e i progetti, con lo strumento comune `leggi_reddit`.
 */

import { randomUUID } from "node:crypto";
import { DURATA_LETTURA_REDDIT_MS, linkReddit, threadInParole, type EsitoLetturaReddit } from "../protocollo/reddit.ts";
import type { EsitoStrumento } from "../protocollo/strumenti.ts";
import type { Ambiente } from "../protocollo/nodi.ts";
import type { RegistroAmbienti } from "./ambienti.ts";

type Registro = Pick<RegistroAmbienti, "stato" | "inviaAlNodo" | "iscriviRiferiti" | "iscriviScollegamenti">;

export class LettoriReddit {
  readonly #ambienti: Registro;
  readonly #attesaMs: number;
  readonly #inAttesa = new Map<string, { idAmbiente: string; risolvi: (esito: EsitoLetturaReddit) => void; scadenza: NodeJS.Timeout }>();

  constructor(ambienti: Registro, attesaMs: number = DURATA_LETTURA_REDDIT_MS) {
    this.#ambienti = ambienti;
    this.#attesaMs = attesaMs;
    ambienti.iscriviRiferiti((idNodo, messaggio) => {
      if (messaggio.tipo !== "leggi-reddit-esito") return;
      const attesa = this.#inAttesa.get(messaggio.idRichiesta);
      if (attesa === undefined || attesa.idAmbiente !== idNodo) return;
      this.#inAttesa.delete(messaggio.idRichiesta);
      clearTimeout(attesa.scadenza);
      attesa.risolvi(messaggio.esito);
    });
    ambienti.iscriviScollegamenti((idNodo) => {
      for (const [id, attesa] of this.#inAttesa) {
        if (attesa.idAmbiente !== idNodo) continue;
        this.#inAttesa.delete(id);
        clearTimeout(attesa.scadenza);
        attesa.risolvi({ esito: "guasto", motivo: "Il PC si è scollegato durante la lettura." });
      }
    });
  }

  /** Il PC su cui leggere: quello indicato, o l'unico pronto; altrimenti perché non si sceglie. */
  #scegli(nome: string | undefined): Ambiente | string {
    const tutti = this.#ambienti.stato().ambienti;
    const conLettore = tutti.filter((uno) => uno.attivo && uno.lettoreReddit !== undefined);
    const elenco = (ambienti: Ambiente[]): string => ambienti.map((uno) => `"${uno.nome}"${uno.lettoreReddit?.preparato === true ? "" : " (mai usato: al primo uso il proprietario entra in Reddit lì)"}`).join(", ");
    if (nome !== undefined && nome.trim() !== "") {
      const cercato = nome.trim().toLowerCase();
      const trovato = tutti.find((uno) => uno.nome.trim().toLowerCase() === cercato);
      if (trovato === undefined) return `Nessun ambiente si chiama "${nome}".${conLettore.length === 0 ? "" : ` Leggono Reddit: ${elenco(conLettore)}.`}`;
      if (!trovato.attivo) return `L'ambiente "${trovato.nome}" è spento: Reddit si legge con il suo Chrome solo a PC acceso.`;
      if (trovato.lettoreReddit === undefined) return `"${trovato.nome}" non legge Reddit: serve un PC Windows con Chrome, con il nodo aggiornato.${conLettore.length === 0 ? "" : ` Leggono Reddit: ${elenco(conLettore)}.`}`;
      return trovato;
    }
    if (conLettore.length === 0) return "Nessun PC acceso legge Reddit adesso: serve un PC Windows con Chrome, acceso e con il nodo aggiornato.";
    const preparati = conLettore.filter((uno) => uno.lettoreReddit?.preparato === true);
    if (preparati.length === 1) return preparati[0] as Ambiente;
    if (preparati.length === 0 && conLettore.length === 1) return conLettore[0] as Ambiente;
    return `Più PC possono leggere Reddit: ${elenco(preparati.length > 0 ? preparati : conLettore)}. Chiedi al proprietario quale usare, poi indicalo in ambiente.`;
  }

  /** Legge il thread e lo dice in parole. Non lancia: l'esito dice com'è andata. */
  async leggi(indirizzo: string, commenti: boolean, nomeAmbiente?: string): Promise<EsitoStrumento> {
    if (linkReddit(indirizzo) === undefined) return { testo: "Serve il link https a un thread Reddit (anche quello di condivisione, /r/…/s/…).", errore: true };
    const ambiente = this.#scegli(nomeAmbiente);
    if (typeof ambiente === "string") return { testo: ambiente, errore: true };
    const esito = await new Promise<EsitoLetturaReddit>((risolvi) => {
      const idRichiesta = randomUUID();
      const scadenza = setTimeout(() => {
        this.#inAttesa.delete(idRichiesta);
        risolvi({ esito: "guasto", motivo: "Il PC non ha risposto in tempo." });
      }, this.#attesaMs);
      scadenza.unref();
      this.#inAttesa.set(idRichiesta, { idAmbiente: ambiente.id, risolvi, scadenza });
      if (!this.#ambienti.inviaAlNodo(ambiente.id, { tipo: "leggi-reddit", idRichiesta, url: indirizzo.trim(), commenti })) {
        clearTimeout(scadenza);
        this.#inAttesa.delete(idRichiesta);
        risolvi({ esito: "guasto", motivo: "Il PC è spento." });
      }
    });
    switch (esito.esito) {
      case "letto":
        return { testo: threadInParole(indirizzo.trim(), ambiente.nome, esito, commenti) };
      case "serve-il-proprietario":
        return { testo: `Su «${ambiente.nome}»: ${esito.motivo} Dillo al proprietario e aspetta: non riprovare finché non te lo dice.`, errore: true };
      case "non-accessibile":
        return { testo: `Link originale: ${indirizzo.trim()}\nSu «${ambiente.nome}» il thread non si legge con l'account di Shinka: ${esito.motivo} È un limite di Reddit (rimosso, privato o inesistente), non un guasto.`, errore: true };
      case "guasto":
        return { testo: `Link originale: ${indirizzo.trim()}\nSu «${ambiente.nome}» la lettura non è riuscita: ${esito.motivo}`, errore: true };
    }
  }
}
