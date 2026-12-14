/**
 * Il monitor dei modelli locali, al centro (ADR 0079): per una conversazione, la Home o un
 * progetto, trova il modello locale che ha scelto e quello di chi implementa, l'ambiente che ne
 * ospita il server, e chiede al suo nodo che cosa fa. Non accende nulla: guarda soltanto.
 */

import { randomUUID } from "node:crypto";
import { conversazioneDellaChat, numeroDellaChat } from "../protocollo/chat-parallele.ts";
import { estensioneDelModello, type Estensione } from "../protocollo/estensioni.ts";
import type { ImpostazioniConversazione } from "../protocollo/impostazioni.ts";
import type { ChiImplementa } from "../protocollo/incarichi.ts";
import type { LetturaDelModello, MonitorDellaConversazione, VoceDelMonitor } from "../protocollo/monitor-modelli.ts";
import type { RiferitoDalNodo } from "../protocollo/nodi.ts";
import { ID_AMBIENTE_DEL_CENTRO, type RegistroAmbienti } from "./ambienti.ts";

/** Quanto si aspetta la risposta di un nodo. */
const ATTESA_MS = 5000;

export interface OpzioniMonitorModelli {
  ambienti: Pick<RegistroAmbienti, "stato" | "inviaAlNodo" | "iscriviRiferiti" | "iscriviScollegamenti">;
  /** I modelli locali dell'ambiente del centro. */
  locale?: { lettura(nome: string, opzioni: { istanza?: string; dopo?: number }): Promise<LetturaDelModello | undefined> };
  /** Le estensioni dell'elenco: dicono dove è acceso ogni modello locale. */
  estensioni(): readonly Estensione[];
  /** Le impostazioni della Home, e quelle in uso in un progetto con il suo ambiente e chi implementa; nulla se il progetto non c'è. */
  home(numero: number): ImpostazioniConversazione | undefined;
  progetto(id: string): { idAmbiente: string; impostazioni: ImpostazioniConversazione; chiImplementa?: ChiImplementa } | undefined;
  attesaMs?: number;
}

/** Fin dove chi guarda ha già letto la console: per modello, l'istanza e l'ultima riga. */
export type GiaLetto = Record<string, { istanza: string; dopo: number }>;

/** «nome:istanza:n,nome2:istanza:n» com'è scritto nell'indirizzo. */
export function leggiGiaLetto(testo: string | undefined): GiaLetto {
  const letto: GiaLetto = Object.create(null) as GiaLetto;
  for (const voce of (testo ?? "").split(",").slice(0, 8)) {
    const [nome, istanza, n] = voce.split(":");
    const dopo = Number(n);
    if (nome && istanza && Number.isInteger(dopo) && dopo >= 0) letto[nome] = { istanza, dopo };
  }
  return letto;
}

export class MonitorDeiModelli {
  readonly #o: OpzioniMonitorModelli;
  readonly #inAttesa = new Map<string, { idAmbiente: string; risolvi: (lettura: LetturaDelModello | { motivo: string }) => void; scadenza: NodeJS.Timeout }>();

  constructor(opzioni: OpzioniMonitorModelli) {
    this.#o = opzioni;
    opzioni.ambienti.iscriviRiferiti((idNodo, messaggio: RiferitoDalNodo) => {
      if (messaggio.tipo !== "monitor-modello-esito") return;
      const attesa = this.#inAttesa.get(messaggio.idRichiesta);
      if (attesa === undefined || attesa.idAmbiente !== idNodo) return;
      this.#inAttesa.delete(messaggio.idRichiesta);
      clearTimeout(attesa.scadenza);
      attesa.risolvi(messaggio.lettura ?? { motivo: messaggio.motivo ?? "Il nodo non l'ha detto." });
    });
    opzioni.ambienti.iscriviScollegamenti((idNodo) => {
      for (const [id, attesa] of this.#inAttesa) {
        if (attesa.idAmbiente !== idNodo) continue;
        this.#inAttesa.delete(id);
        clearTimeout(attesa.scadenza);
        attesa.risolvi({ motivo: "Il nodo si è scollegato." });
      }
    });
  }

  /**
   * L'ambiente che ospita il server di un modello per una conversazione di un ambiente: il suo, se
   * lì il modello è acceso; altrimenti quello in cui è acceso e in rete (ADR 0053).
   */
  #dove(nome: string, idAmbienteDellaConversazione: string): string | undefined {
    const estensione = this.#o.estensioni().find((una) => una.nome === nome && una.definizione.tipo === "modello-locale");
    if (estensione === undefined) return undefined;
    const accesi = estensione.ambienti.filter((dove) => dove.accesa);
    const inRete = accesi.filter((dove) => dove.inRete !== undefined);
    const attivi = new Set(this.#o.ambienti.stato().ambienti.filter((ambiente) => ambiente.attivo).map((ambiente) => ambiente.id));
    return (accesi.find((dove) => dove.idAmbiente === idAmbienteDellaConversazione) ?? inRete.find((dove) => attivi.has(dove.idAmbiente)) ?? inRete[0])?.idAmbiente;
  }

  async #leggi(idAmbiente: string, nome: string, gia: { istanza: string; dopo: number } | undefined): Promise<LetturaDelModello | { motivo: string }> {
    const opzioni = gia === undefined ? {} : { istanza: gia.istanza, dopo: gia.dopo };
    if (idAmbiente === ID_AMBIENTE_DEL_CENTRO) {
      const letta = await this.#o.locale?.lettura(nome, opzioni);
      return letta ?? { motivo: "Il modello non è in questo ambiente." };
    }
    return new Promise((risolvi) => {
      const idRichiesta = randomUUID();
      const scadenza = setTimeout(() => {
        this.#inAttesa.delete(idRichiesta);
        risolvi({ motivo: "Il nodo non ha risposto: se è di una versione precedente non conosce il monitor, e va aggiornato." });
      }, this.#o.attesaMs ?? ATTESA_MS);
      this.#inAttesa.set(idRichiesta, { idAmbiente, risolvi, scadenza });
      if (!this.#o.ambienti.inviaAlNodo(idAmbiente, { tipo: "monitor-modello", idRichiesta, nome, ...opzioni })) {
        clearTimeout(scadenza);
        this.#inAttesa.delete(idRichiesta);
        risolvi({ motivo: "Il nodo non è collegato." });
      }
    });
  }

  /** Che cosa fanno i modelli locali di una conversazione: «home», o l'identificativo di un progetto. */
  async della(conversazione: string, gia: GiaLetto = {}): Promise<MonitorDellaConversazione | undefined> {
    let idAmbiente = ID_AMBIENTE_DEL_CENTRO;
    const seguiti: { ruolo: VoceDelMonitor["ruolo"]; modello: string | undefined }[] = [];
    const numero = numeroDellaChat(conversazione);
    if (conversazione === conversazioneDellaChat("home", numero)) {
      const impostazioni = this.#o.home(numero);
      if (impostazioni === undefined) return undefined;
      seguiti.push({ ruolo: "conversazione", modello: impostazioni.modello });
    } else {
      const progetto = this.#o.progetto(conversazione);
      if (progetto === undefined) return undefined;
      idAmbiente = progetto.idAmbiente;
      seguiti.push({ ruolo: "conversazione", modello: progetto.impostazioni.modello }, { ruolo: "chi-implementa", modello: progetto.chiImplementa?.modello });
    }
    const ambienti = this.#o.ambienti.stato().ambienti;
    const nomi = new Map<string, VoceDelMonitor["ruolo"]>();
    for (const { ruolo, modello } of seguiti) {
      const nome = estensioneDelModello(modello);
      if (nome !== undefined) nomi.set(nome, nomi.has(nome) ? "entrambi" : ruolo);
    }
    const voci = await Promise.all([...nomi].map(async ([nome, ruolo]): Promise<VoceDelMonitor> => {
      const dove = this.#dove(nome, idAmbiente);
      const ambiente = ambienti.find((uno) => uno.id === dove);
      const nomeAmbiente = ambiente?.nome ?? dove ?? "";
      if (dove === undefined || ambiente === undefined) {
        return { ruolo, nome, modello: nome, idAmbiente: dove ?? "", nomeAmbiente, stato: "non-acceso", dettaglio: "Il modello non è disponibile per questa conversazione.", porta: 0, misure: { fonti: [] }, console: { disponibile: false, righe: [], ultima: 0 } };
      }
      if (!ambiente.attivo) {
        return { ruolo, nome, modello: nome, idAmbiente: dove, nomeAmbiente, stato: "nodo-spento", dettaglio: `L'ambiente «${nomeAmbiente}» non è collegato.`, porta: 0, misure: { fonti: [] }, console: { disponibile: false, righe: [], ultima: 0 } };
      }
      const letta = await this.#leggi(dove, nome, gia[nome]);
      return "motivo" in letta
          ? { ruolo, nome, modello: nome, idAmbiente: dove, nomeAmbiente, stato: "errore", dettaglio: letta.motivo, porta: 0, misure: { fonti: [] }, console: { disponibile: false, righe: [], ultima: 0 } }
          : { ...letta, ruolo, idAmbiente: dove, nomeAmbiente };
    }));
    return voci.length === 0 ? { voci, nota: "Questa conversazione non usa un modello locale: sceglilo nel menu del modello." } : { voci };
  }
}
