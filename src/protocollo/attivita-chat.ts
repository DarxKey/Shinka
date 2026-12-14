import type { CondizioneProgetto } from "./progetti.ts";
import type { Motore } from "./impostazioni.ts";

/** Riepilogo autenticato, senza trascritti, comandi o istruzioni dei lavori programmati. */
export interface ChatInVista {
  idProgetto?: string;
  numero: number;
  versione: string;
  passo?: string;
  nome: string;
  nodo: string;
  titolo: string;
  condizione: CondizioneProgetto;
  motore?: Motore;
  modello?: string;
  incarico?: string;
  inSfondo?: number;
  ultima?: string;
  fine?: { quando: string; riuscito: boolean; durataMs: number };
  programmati?: string[];
}
