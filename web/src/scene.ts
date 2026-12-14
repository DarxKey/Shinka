import type { ChatInVista } from "../../src/protocollo/attivita-chat.ts";

export const SFONDI = { carta: "Carta", alba: "Alba", lago: "Lago", aurora: "Aurora" };
export type Sfondo = keyof typeof SFONDI;
export interface Scena {
  nome: string;
  sfondo: Sfondo;
  chat: string[];
}

export function chiaveChat(voce: ChatInVista): string {
  return (voce.idProgetto ?? "home") + ":" + voce.numero + (voce.numero === 1 ? "" : ":" + voce.versione);
}

export function leggiScene(valore: string | null): Scena[] {
  try {
    const elenco: unknown = JSON.parse(valore ?? "[]");
    if (Array.isArray(elenco)) return elenco.filter((s) => s && typeof s.nome === "string" && Object.hasOwn(SFONDI, s.sfondo)
      && Array.isArray(s.chat) && new Set(s.chat).size === s.chat.length && s.chat.every((c: unknown) => typeof c === "string") && s.chat.length <= MASSIMO_RIQUADRI);
  } catch { /* Una preferenza illeggibile non deve impedire di aprire la Home. */ }
  return [];
}

export function fase(voce: ChatInVista, visto?: string) {
  if (voce.condizione === "aspetta-te") return "attesa";
  if (voce.condizione === "ambiente-spento") return "fermo";
  if (voce.condizione === "al-lavoro" || voce.incarico || voce.inSfondo || voce.programmati?.length) return "lavoro";
  return voce.fine && voce.fine.quando !== visto ? "verifica" : "fermo";
}

export const MASSIMO_RIQUADRI = 4;

/** Si continua la disposizione se contiene già la chat, altrimenti si parte dalla chat aperta. */
export function selezioneIniziale(scena: Scena, elenco: ChatInVista[], corrente?: { progetto: string | undefined; numero: number }): string[] {
  const presenti = new Set(elenco.map(chiaveChat));
  const selezione = scena.chat.filter((id) => presenti.has(id));
  if (!corrente) return selezione;
  const voce = elenco.find((v) => v.idProgetto === corrente.progetto && v.numero === corrente.numero);
  if (!voce) return [];
  const id = chiaveChat(voce);
  return selezione.includes(id) ? selezione : [id];
}

/** Recupera la vecchia coppia solo quando non esiste ancora una disposizione. */
export function coppiaPrecedente(valore: string | null, principale: string): string[] {
  try {
    const altra = JSON.parse(valore ?? "null");
    const id = altra?.tipo === "home" ? "home" : altra?.tipo === "progetto" ? altra.id : undefined;
    if (typeof id === "string" && id && id !== principale) return [principale + ":1", id + ":1"];
  } catch { /* Preferenza di una vecchia installazione. */ }
  return [];
}
