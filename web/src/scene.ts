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
      && Array.isArray(s.chat) && new Set(s.chat).size === s.chat.length && s.chat.every((c: unknown) => typeof c === "string") && s.chat.length <= 4);
  } catch { /* Una preferenza illeggibile non deve impedire di aprire la Home. */ }
  return [];
}

export function fase(voce: ChatInVista, visto?: string) {
  if (voce.condizione === "aspetta-te") return "attesa";
  if (voce.condizione === "ambiente-spento") return "fermo";
  if (voce.condizione === "al-lavoro" || voce.incarico || voce.inSfondo || voce.programmati?.length) return "lavoro";
  return voce.fine && voce.fine.quando !== visto ? "verifica" : "fermo";
}
