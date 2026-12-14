import { etichettaDi } from "../protocollo/azioni-in-parole.ts";
import type { ChatInVista } from "../protocollo/attivita-chat.ts";
import { conversazioneDellaChat } from "../protocollo/chat-parallele.ts";
import { descriviChiImplementa } from "../protocollo/incarichi.ts";
import type { ImpostazioniConversazione } from "../protocollo/impostazioni.ts";
import type { Canale } from "./canale.ts";
import type { Home } from "./home.ts";
import type { LavoriDeiProgetti } from "./lavori.ts";
import type { LavoriProgrammati } from "./programmati.ts";

// Un taglio cambia la versione. Altrimenti bastano gli eventi aggiunti dopo l'ultima lettura.
interface Sintesi {
  versione: string;
  fino: number;
  fine?: ChatInVista["fine"];
  proposte: Set<string>;
  scelta: boolean;
  azioni: Map<string, string>;
}
const sintesi = new WeakMap<Canale, Sintesi>();
function avanzamento(canale: Canale): Sintesi {
  const { versione } = canale.indice;
  let stato = sintesi.get(canale);
  if (!stato || stato.versione !== versione) {
    stato = { versione, fino: 0, proposte: new Set(), scelta: false, azioni: new Map() };
    sintesi.set(canale, stato);
  }
  for (const { evento, quando } of canale.archiviati.slice(stato.fino)) {
    switch (evento.tipo) {
      case "turno-concluso":
        stato.fine = { quando, riuscito: evento.riuscito && !evento.interrotto, durataMs: evento.durataMs };
        stato.azioni.clear();
        break;
      case "azione-iniziata": stato.azioni.set(evento.idAzione, etichettaDi(evento.strumento)); break;
      case "azione-conclusa": stato.azioni.delete(evento.idAzione); break;
      case "proposta-progetto": case "sviluppo-proposto": case "estensione-proposta": case "interfaccia-proposta":
        stato.proposte.add(evento.idProposta);
        break;
      case "proposta-decisa": case "sviluppo-deciso": case "estensione-decisa": case "interfaccia-decisa":
        stato.proposte.delete(evento.idProposta);
        break;
      case "scelta-richiesta": stato.scelta = true; break;
      case "messaggio-proprietario": stato.scelta = false; break;
    }
  }
  stato.fino = canale.archiviati.length;
  return stato;
}

function riepilogo(canale: Canale, scelta: ImpostazioniConversazione) {
  const evento = canale.ricordato("stato");
  const stato = evento?.tipo === "stato" ? evento.stato : undefined;
  const { turni, permessi } = canale.sospesi;
  const { proposte, scelta: domanda, fine, versione, azioni } = avanzamento(canale);
  const passo = [...azioni.values()].at(-1);
  const condizione = permessi || proposte.size || domanda ? "aspetta-te" as const : turni ? "al-lavoro" as const : "fermo" as const;
  const motore = (turni ? stato?.motore : undefined) ?? scelta.motore ?? stato?.motore;
  const modello = (turni ? stato?.modello : undefined) ?? scelta.modello;
  const ultima = canale.ultimoMessaggioIl;
  return {
    condizione, versione, ...(passo && { passo }), ...(motore && { motore }), ...(modello && { modello }),
    ...(ultima && { ultima }), ...(fine && { fine }),
    ...(stato?.inSfondo && { inSfondo: stato.inSfondo }),
  };
}

export function attivitaChat(home: Home, lavori: LavoriDeiProgetti, centro: string, programmati?: LavoriProgrammati): ChatInVista[] {
  const voci: ChatInVista[] = [];
  for (const { numero } of [home, ...home.condizioniDelleChat()]) {
    const casa = home.chat(numero);
    if (casa) voci.push({
      numero, nome: "Home", nodo: centro, titolo: casa.titoloChat ?? "Nuova chat",
      ...riepilogo(casa.canale, casa.impostazioni),
    });
  }
  for (const progetto of lavori.stato().progetti) {
    for (const { numero } of [{ numero: 1 }, ...(progetto.chat ?? [])]) {
      const id = conversazioneDellaChat(progetto.id, numero);
      const canale = lavori.canale(id);
      if (!canale) continue;
      const chi = numero === 1 && lavori.esecutoreAttivo(progetto.id);
      const dati = riepilogo(canale, lavori.impostazioniInUso(id));
      voci.push({
        ...dati, idProgetto: progetto.id, numero, nome: progetto.nome, nodo: progetto.nomeAmbiente,
        titolo: canale.titoloChat ?? (numero === 1 ? progetto.nome : "Nuova chat"),
        ...(chi && { incarico: descriviChiImplementa(chi) }),
        condizione: progetto.condizione === "ambiente-spento" ? "ambiente-spento" : dati.condizione,
      });
    }
  }
  for (const lavoro of programmati?.stato().lavori ?? []) {
    if (!lavoro.inCorso) continue;
    const id = lavoro.dove.tipo === "home" ? undefined : lavoro.dove.id;
    const voce = voci.find((v) => v.numero === 1 && v.idProgetto === id);
    if (voce) (voce.programmati ??= []).push(lavoro.titolo);
  }
  return voci;
}
