/**
 * Il file con cui le estensioni passano da una Shinka a un'altra (ADR 0071): le definizioni delle
 * estensioni dei motori, con i soli nomi delle chiavi che vogliono dal vault, e le estensioni
 * dell'interfaccia con le loro pagine. Niente valori di chiavi, niente stato degli ambienti.
 * Nell'altra Shinka ciascuna diventa una scheda da confermare.
 */

import { leggiDefinizione, leggiVarianti, type DefinizioneEstensione } from "./estensioni.ts";
import type { Motore } from "./impostazioni.ts";
import { leggiRichiestaInterfaccia, type RichiestaInterfaccia } from "./interfaccia.ts";

export const FORMATO_SCAMBIO = "shinka-estensioni";
/** Quanto può pesare il file, al massimo. */
export const PESO_MASSIMO_SCAMBIO = 8 * 1024 * 1024;

export interface EstensioneDaScambiare {
  nome: string;
  descrizione: string;
  definizione: DefinizioneEstensione;
  /** I nomi delle chiavi che vuole dal vault: i valori li scrive il proprietario dell'altra Shinka. */
  chiavi: string[];
  /** Le definizioni per motore, se ne ha (ADR 0078). */
  varianti?: Partial<Record<Motore, DefinizioneEstensione>>;
}

export interface FileDiEstensioni {
  formato: typeof FORMATO_SCAMBIO;
  versione: 1;
  esportatoIl: string;
  motori: EstensioneDaScambiare[];
  interfaccia: RichiestaInterfaccia[];
}

/** Il nome del file scaricato. */
export function nomeDelFileDiEstensioni(quando: Date): string {
  return `shinka-estensioni-${quando.toISOString().slice(0, 10)}.json`;
}

/** Legge un file di estensioni, controllandolo voce per voce. */
export function leggiFileDiEstensioni(valore: unknown): FileDiEstensioni | { motivo: string } {
  if (typeof valore !== "object" || valore === null) return { motivo: "Non è un file di estensioni di Shinka." };
  const campi = valore as Record<string, unknown>;
  if (campi.formato !== FORMATO_SCAMBIO) return { motivo: "Non è un file di estensioni di Shinka." };
  if (campi.versione !== 1) return { motivo: "Il file è di una versione di Shinka più nuova: aggiorna questa prima di importarlo." };
  if (!Array.isArray(campi.motori) || !Array.isArray(campi.interfaccia)) return { motivo: "Il file è rovinato: mancano gli elenchi delle estensioni." };
  if (campi.motori.length + campi.interfaccia.length === 0) return { motivo: "Il file non contiene estensioni." };
  if (campi.motori.length + campi.interfaccia.length > 100) return { motivo: "Il file contiene troppe estensioni." };
  const motori: EstensioneDaScambiare[] = [];
  for (const voce of campi.motori) {
    const una = (typeof voce === "object" && voce !== null ? voce : {}) as Record<string, unknown>;
    const definizione = leggiDefinizione(una.definizione);
    const chiavi = Array.isArray(una.chiavi) && una.chiavi.every((chiave) => typeof chiave === "string") ? (una.chiavi as string[]) : undefined;
    if (typeof una.nome !== "string" || typeof una.descrizione !== "string" || definizione === undefined || chiavi === undefined) {
      return { motivo: `Il file è rovinato: l'estensione ${typeof una.nome === "string" ? `«${una.nome}»` : "senza nome"} non si legge.` };
    }
    const varianti = leggiVarianti(una.varianti);
    motori.push({ nome: una.nome, descrizione: una.descrizione, definizione, chiavi, ...(varianti === undefined ? {} : { varianti }) });
  }
  const interfaccia: RichiestaInterfaccia[] = [];
  for (const voce of campi.interfaccia) {
    const letta = leggiRichiestaInterfaccia(voce);
    if ("motivo" in letta) return { motivo: `Il file è rovinato: un'estensione dell'interfaccia non si legge (${letta.motivo})` };
    interfaccia.push(letta);
  }
  return { formato: FORMATO_SCAMBIO, versione: 1, esportatoIl: typeof campi.esportatoIl === "string" ? campi.esportatoIl : "", motori, interfaccia };
}
