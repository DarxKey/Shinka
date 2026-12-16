/**
 * Ciò che un nodo e il centro si dicono sul loro collegamento, e ciò che l'interfaccia
 * vede degli ambienti. Sono dati semplici, serializzabili in JSON.
 */

import type { LetturaDelModello } from "./monitor-modelli.ts";
import type { EsitoLetturaReddit } from "./reddit.ts";
import type { StatoChrome } from "./browser-del-pc.ts";
import type { Sigillo } from "./sigillo.ts";
import type { AzioneInAmbiente, EsitoAzione } from "./azioni.ts";
import type { RichiestaAllaConversazione } from "./modifiche.ts";
import type { AnteprimaRiavvolgimento, DecisionePermesso, EventoConversazione, RispostaAParte, RispostaAlleDomande } from "./eventi.ts";
import type { Allegato, Immagine } from "./allegati.ts";
import type { Impegno, ImpostazioniConversazione, ModelloDisponibile, Motore } from "./impostazioni.ts";
import type { EsitoAccessi, RichiestaAccessi } from "./accessi.ts";
import type { RisorseDellAmbiente } from "./risorse.ts";
import type { SkillDistribuita } from "./skill.ts";
import type { ChiaviConsegnate, EsitoProva, EstensioneDistribuita, EstensioniDellAmbiente } from "./estensioni.ts";
import type { ComandoAnteprima, RiferitoAnteprima } from "./anteprima.ts";
import type { ComandoApplicazione, RiferitoApplicazione } from "./applicazioni.ts";
import type { ComandoFile, RiferitoFile } from "./file-progetto.ts";
import type { ComandoTerminale, RiferitoTerminale } from "./terminale.ts";
import type { FileDiVersione } from "./versione.ts";
import type { EsitoPreparazione, PreparazioneDelProgetto } from "./avvio-progetto.ts";
import type { ComandoOffline, ConsegnaOffline } from "./offline.ts";

/** Indirizzo, sul centro, a cui i nodi si collegano. */
export const PERCORSO_COLLEGAMENTO = "/api/nodi/collegamento";

/**
 * Il nome con cui un nodo chiede al centro, aprendo il collegamento cifrato, il certificato dei
 * nodi (ADR 0040): non è un nome della rete, e nessun browser lo chiede.
 */
export const NOME_TLS_DEI_NODI = "nodi.shinka.invalid";

/** Ogni quanto un nodo si fa sentire. */
export const INTERVALLO_BATTITO_MS = 15_000;

/** Dopo quanto silenzio il centro considera spento un ambiente. */
export const SILENZIO_MASSIMO_MS = 45_000;

/** Entro quanto tempo dal collegamento un nodo deve presentarsi. */
export const TEMPO_PER_PRESENTARSI_MS = 5_000;

/** Ciò che un nodo riferisce al centro mentre lavora. */
export type RiferitoDalNodo =
  /** Un evento di una conversazione che gira in questo ambiente. */
  | { tipo: "evento"; idConversazione: string; evento: EventoConversazione }
  /** L'harness ha assegnato o cambiato l'identificativo da cui riprendere la conversazione. */
  | { tipo: "id-sessione"; idConversazione: string; idSessione: string }
  /**
   * `filePortati` c'è quando il progetto doveva nascere con i file di un argomento della Home;
   * `git` quando la cartella è stata adottata, e dice se è già un repository.
   */
  | { tipo: "cartella-creata"; idRichiesta: string; percorso: string; filePortati?: number; git?: boolean }
  | { tipo: "cartella-non-creata"; idRichiesta: string; motivo: string }
  /** Com'è andato un riavvolgimento: l'anteprima dei file, oppure il motivo per cui non si può. */
  | { tipo: "riavvolgimento-esito"; idRichiesta: string; anteprima?: AnteprimaRiavvolgimento; motivo?: string }
  /** Ciò che la conversazione risponde a una richiesta sulle modifiche: il centro lo legge secondo la richiesta. */
  | { tipo: "risposta-della-conversazione"; idRichiesta: string; risposta: unknown }
  /** La risposta a una domanda a parte, oppure perché non è arrivata. */
  | { tipo: "a-parte-esito"; idRichiesta: string; risposta: RispostaAParte }
  /** Il nodo ha cominciato a preparare la cartella: un nodo di prima non lo dice, e il centro non lo aspetta oltre. */
  | { tipo: "preparazione-cominciata"; idRichiesta: string }
  /** Com'è andata la preparazione della cartella di un progetto nuovo. */
  | { tipo: "progetto-preparato"; idRichiesta: string; esiti: EsitoPreparazione[] }
  /** Com'è andata un'azione chiesta dalla Home. */
  | { tipo: "azione-conclusa"; idRichiesta: string; esito: EsitoAzione }
  /** Una conversazione di questo ambiente usa uno strumento di Shinka, che si esegue al centro. */
  | {
      tipo: "strumento";
      idRichiesta: string;
      idConversazione: string;
      nome: string;
      argomenti: Record<string, unknown>;
    }
  /** Com'è andata la prova di un'estensione in questo ambiente: è partita, oppure no. */
  | { tipo: "estensione-provata"; idRichiesta: string; esito: EsitoProva }
  /** Ciò che il proprietario ha già installato in questo ambiente, fuori da Shinka. */
  | { tipo: "estensioni-guardate"; idRichiesta: string; viste?: EstensioniDellAmbiente; motivo?: string }
  /** Un'estensione di questo ambiente sta per partire e vuole le sue chiavi dal vault. */
  | { tipo: "chiavi-richieste"; idRichiesta: string; estensione: string }
  /** La versione nuova è al suo posto accanto a quella in funzione: il nodo sta per ripartire con quella. */
  | { tipo: "aggiornamento-pronto"; idRichiesta: string }
  /** La versione nuova non si è potuta preparare: il nodo resta com'è. */
  | { tipo: "aggiornamento-non-riuscito"; idRichiesta: string; motivo: string }
  /** Com'è andata una richiesta sugli accessi dei motori in questo ambiente. */
  | { tipo: "accessi-esito"; idRichiesta: string; esito: EsitoAccessi }
  /** Le risorse di questo ambiente, lette adesso: per la sua pagina. */
  | { tipo: "risorse-esito"; idRichiesta: string; risorse: RisorseDellAmbiente }
  /** Com'è andata la richiesta di terminare un processo di Shinka. */
  | { tipo: "processo-terminato"; idRichiesta: string; riuscita: boolean; testo: string }
  /**
   * Com'è andata la scelta della cartella dei progetti: il percorso salvato, e se il nodo riparte
   * adesso per usarlo (con il suo guardiano) o lo userà dal prossimo avvio; oppure perché no.
   */
  | { tipo: "cartella-progetti-esito"; idRichiesta: string; percorso?: string; riparte?: boolean; motivo?: string }
  /** Com'è andata la scelta di Chrome per Claude: com'è adesso, e se il nodo riparte per usarla; oppure perché no. */
  | { tipo: "browser-del-pc-esito"; idRichiesta: string; attivo?: boolean; riparte?: boolean; motivo?: string }
  /** Com'è finito un comando che il nodo ha eseguito con una credenziale data al suo ambiente. */
  | { tipo: "esito-su-host"; idRichiesta: string; esito: EsitoSuHost }
  /** Com'è andata la scelta di far partire il nodo a ogni accesso a Windows. */
  | { tipo: "avvio-con-windows-esito"; idRichiesta: string; attivo?: boolean; motivo?: string }
  /** Com'è finita la lettura di un thread Reddit (ADR 0069). */
  | { tipo: "leggi-reddit-esito"; idRichiesta: string; esito: EsitoLetturaReddit }
  /** Com'è finito il cambio della modalità amministratore (ADR 0067); con `riparte` il nodo sta ripartendo. */
  | { tipo: "amministratore-esito"; idRichiesta: string; attivo?: boolean; riparte?: boolean; motivo?: string }
  /** Il modello locale in rete chiesto dal centro risponde sulla sua porta, oppure perché no. */
  | { tipo: "modello-preso"; idPresa: string; porta?: number; motivo?: string }
  /** Che cosa fa il server del modello chiesto; nulla se il modello qui non c'è. */
  | { tipo: "monitor-modello-esito"; idRichiesta: string; lettura?: LetturaDelModello; motivo?: string }
  /** I modelli tra cui scegliere in questo ambiente, per la scheda di un progetto che nasce qui. */
  | { tipo: "modelli-esito"; idRichiesta: string; modelli: ModelloDisponibile[] }
  /** Com'è il ponte di questo nodo per le macchine che non vedono il centro (ADR 0058): aperto su una porta, chiuso, o perché non si è aperto. */
  | { tipo: "ponte-esito"; porta?: number; motivo?: string }
  /** Ciò che esce dal terminale di un progetto di questo ambiente. */
  | RiferitoTerminale
  /** Ciò che risponde l'applicazione di un progetto di questo ambiente, per l'anteprima. */
  | RiferitoAnteprima
  /** L'applicazione di un progetto di questo ambiente. */
  | RiferitoApplicazione
  /** Ciò che il pannello File ha chiesto dei file di un progetto di questo ambiente. */
  | RiferitoFile
  /** Il lavoro fatto offline, consegnato al ritorno (ADR 0056). */
  | ConsegnaOffline;

/** Dal nodo al centro. */
export type MessaggioNodo =
  | {
      tipo: "presentazione";
      idNodo: string;
      /** Noto solo al nodo; al centro ne resta l'impronta. */
      segreto: string;
      /**
       * Il segreto con cui il nodo vuole sostituire il suo, perché quello è passato in chiaro: il
       * centro lo prende solo su un collegamento cifrato, e lo conferma nell'accoglienza.
       */
      segretoProssimo?: string;
      nome: string;
      /** Che cosa offre questo ambiente, per esempio "Unity, Blender". */
      descrizione: string;
      /** Sistema operativo, per esempio "Windows 11". */
      sistema: string;
      /** Cartella in cui nascono le cartelle dei progetti nuovi. */
      radiceProgetti: string;
      /** La versione di Shinka che questo nodo sta eseguendo, se lo sa. */
      versione?: string;
      /** Vero se questo nodo è tenuto acceso dal suo guardiano, e quindi sa cambiare versione da solo. */
      siAggiorna?: boolean;
      /** L'ultimo aggiornamento, se non è partito e il nodo è tornato alla versione di prima. */
      aggiornamentoFallito?: { versione: string; motivo: string };
      /** L'indirizzo con cui questo nodo raggiunge il centro: quello giusto per reinstallarlo. */
      centro?: string;
      /** Su Windows: vero se il nodo parte a ogni accesso, falso se no. Manca dove non si sa o non vale. */
      avvioConWindows?: boolean;
      /** Su Windows, con l'icona: se il proprietario lo fa partire come amministratore, e se adesso lo è (ADR 0067). */
      amministratore?: StatoAmministratore;
      /** Sa leggere Reddit con il suo Chrome a parte (ADR 0069); `preparato` se il profilo c'è già. */
      lettoreReddit?: { preparato: boolean };
      /** I progetti con lavoro fatto offline da consegnare (ADR 0056): finché non arriva, il centro non vi scrive. */
      offline?: string[];
      /**
       * La chiave pubblica X25519 con cui il nodo riceve le credenziali del vault che il proprietario
       * gli dà (ADR 0062), in SPKI e base64. Un nodo di prima non la dice, e non ne riceve.
       */
      chiaveVault?: string;
      /** Che cosa c'è su questa macchina per guidare Chrome (ADR 0063); manca dove non vale o in un nodo di prima. */
      chrome?: StatoChrome;
      /** Vero se il proprietario ha acceso Chrome per Claude in questo ambiente. */
      browserDelPc?: boolean;
    }
  | { tipo: "battito" }
  | RiferitoDalNodo;

/** Ciò che il centro chiede a un nodo di fare nel suo ambiente. */
export type ComandoPerNodo =
  /** Termina un processo acceso da Shinka in questo ambiente, con ciò che ha avviato. Il nodo rifiuta gli altri. */
  | { tipo: "termina-processo"; idRichiesta: string; pid: number }
  /** Su Windows: fa partire il nodo, con la sua icona, a ogni accesso, oppure smette. */
  | { tipo: "avvio-con-windows"; idRichiesta: string; attivo: boolean }
  /** Leggere un thread Reddit nel Chrome a parte di questo PC (ADR 0069). */
  | { tipo: "leggi-reddit"; idRichiesta: string; url: string; commenti: boolean }
  /** Far partire il nodo come amministratore, oppure no (ADR 0067): sul PC Windows chiede di confermarlo. */
  | { tipo: "amministratore"; idRichiesta: string; attivo: boolean }
  /**
   * Una conversazione di un altro ambiente usa un modello locale in rete di questo: il nodo accende
   * il server, se serve, e lo tiene acceso finché il centro non lo lascia (ADR 0053).
   */
  | { tipo: "prendi-modello"; idPresa: string; modello: string; impegno?: Impegno }
  /** La conversazione dell'altro ambiente ha finito con il modello: il server si spegne dopo il solito tempo. */
  | { tipo: "lascia-modello"; idPresa: string }
  /** Che cosa fa il server di un modello locale, per il monitor (ADR 0079): le righe dopo `dopo` dell'istanza `istanza`. */
  | { tipo: "monitor-modello"; idRichiesta: string; nome: string; istanza?: string; dopo?: number }
  /** Apre il ponte su questa porta, o lo chiude (ADR 0058). Il centro lo ridice a ogni collegamento. */
  | { tipo: "ponte"; porta: number | null }
  /**
   * Crea la cartella di un progetto nuovo. Fallisce se esiste già. Con `daArgomento` ci copia
   * i file che quell'argomento della Home ha in questo ambiente.
   */
  | { tipo: "crea-cartella"; idRichiesta: string; nomeCartella: string; brief: string; daArgomento?: string }
  /** Prepara la cartella di un progetto nuovo per le estensioni scelte, prima del suo primo messaggio. */
  | { tipo: "prepara-progetto"; idRichiesta: string; cartella: string; preparazioni: PreparazioneDelProgetto[] }
  /**
   * Prende come cartella di un progetto una cartella che esiste già, senza toccarla: il nodo
   * controlla che ci sia e dice se è un repository Git. Un nodo di prima non lo conosce e tace.
   */
  | { tipo: "adotta-cartella"; idRichiesta: string; percorso: string }
  /** Prepara una conversazione di progetto in una cartella, riprendendola se esiste già. */
  | {
      tipo: "apri-conversazione";
      idConversazione: string;
      cartella: string;
      idSessione?: string;
      impostazioni: ImpostazioniConversazione;
      /** Le estensioni scelte per il progetto, tra quelle accese nell'ambiente. Senza, tutte. */
      estensioni?: string[];
      /** Il motore predefinito dell'installazione, che è del centro: vale se le impostazioni non ne scelgono uno. */
      motorePredefinito?: Motore;
      /**
       * Il proprietario la sta guardando: il motore parte subito e dice modelli, comandi e contesto,
       * prima del primo messaggio. Vale anche per una conversazione già aperta. Un nodo di prima lo ignora.
       */
      prepara?: true;
    }
  /** Una richiesta sugli accessi dei motori in questo ambiente: com'è, entrare, uscire. */
  | { tipo: "accessi"; idRichiesta: string; richiesta: RichiestaAccessi }
  /** Il proprietario sta guardando la pagina di questo ambiente: come stanno le sue risorse. */
  | { tipo: "risorse"; idRichiesta: string }
  /**
   * Il proprietario sceglie dalla pagina degli ambienti la cartella in cui nascono i progetti nuovi:
   * il nodo la crea se serve, controlla di poterci scrivere e la salva tra le sue scelte. Quelli che
   * esistono restano dove sono. Un nodo di prima non lo conosce e tace.
   */
  | { tipo: "cartella-progetti"; idRichiesta: string; percorso: string }
  /** Il proprietario accende o spegne Chrome per Claude in questo ambiente (ADR 0063). */
  | { tipo: "browser-del-pc"; idRichiesta: string; attivo: boolean }
  /**
   * Le credenziali per SSH che il proprietario ha dato a questo ambiente (ADR 0062), in un sigillo
   * che solo la chiave del nodo apre: il nodo le tiene in memoria al posto di quelle di prima.
   */
  | { tipo: "credenziali"; sigillo: Sigillo }
  /** Il vault si è chiuso, o all'ambiente non è data più nessuna credenziale: il nodo le dimentica. */
  | { tipo: "dimentica-credenziali" }
  /**
   * Un comando su un host che il gateway non raggiunge, con una credenziale data a questo ambiente:
   * il gateway lo ha già controllato, il nodo lo ricontrolla e lo esegue.
   */
  | { tipo: "esegui-su-host"; idRichiesta: string; credenziale: string; host: string; comando: string; secondi: number }
  /**
   * Il proprietario sta scegliendo il modello di un progetto che nasce qui: i modelli dei motori con
   * un accesso in questo ambiente, e i modelli locali accesi qui. Un nodo di prima non lo conosce e tace.
   */
  | { tipo: "modelli"; idRichiesta: string }
  /** Cambia le impostazioni di una conversazione già aperta. */
  | { tipo: "imposta"; idConversazione: string; impostazioni: ImpostazioniConversazione }
  /** Con `subito` ferma il lavoro in corso e parte dopo; un nodo di prima lo ignora e lo mette nel turno. */
  | { tipo: "messaggio"; idConversazione: string; testo: string; allegati?: Allegato[]; subito?: true }
  /** Aggiunge un'informazione al contesto di una conversazione, senza far rispondere Claude. */
  | { tipo: "annota"; idConversazione: string; testo: string }
  /** La risposta del centro a uno strumento di Shinka usato da una conversazione di questo ambiente. */
  | { tipo: "esito-strumento"; idRichiesta: string; testo: string; errore?: true; immagine?: Immagine }
  /** Le skill di Shinka come sono adesso, tutte: l'ambiente ne tiene una copia uguale. */
  | { tipo: "skill"; skill: SkillDistribuita[] }
  /** Le estensioni accese in questo ambiente, tutte: valgono per le conversazioni che partono da adesso. */
  | { tipo: "estensioni"; estensioni: EstensioneDistribuita[] }
  /** Avvia una volta un'estensione in questo ambiente e di' se parte e con quali strumenti. */
  | { tipo: "prova-estensione"; idRichiesta: string; estensione: EstensioneDistribuita }
  /** Guarda che cosa il proprietario ha già installato in questo ambiente. */
  | { tipo: "guarda-estensioni"; idRichiesta: string }
  /** La risposta del centro a `chiavi-richieste`: i valori, oppure perché non ci sono. */
  | { tipo: "chiavi-consegnate"; idRichiesta: string; chiavi: ChiaviConsegnate }
  /**
   * Passa a questa versione di Shinka: i file sono quelli della versione in funzione al centro.
   * Lo fa solo un nodo tenuto acceso dal suo guardiano, che torna indietro se la nuova non si collega.
   */
  | { tipo: "aggiorna"; idRichiesta: string; versione: string; file: FileDiVersione[] }
  | {
      tipo: "decidi-permesso";
      idConversazione: string;
      idPermesso: string;
      decisione: DecisionePermesso;
      /** Il consenso vale anche per le prossime volte (Approva sempre). */
      sempre?: true;
    }
  /**
   * Riprende una conversazione da prima di un messaggio del proprietario: con `prova` dice soltanto
   * quali file tornerebbero com'erano; altrimenti riparte, e con `file` li riporta.
   */
  | { tipo: "riavvolgi"; idRichiesta: string; idConversazione: string; idMessaggio: string; prova: boolean; file: boolean }
  /** Le versioni di un file cambiato in un turno, o il ritorno indietro di alcuni file. */
  | { tipo: "alla-conversazione"; idRichiesta: string; idConversazione: string; richiesta: RichiestaAllaConversazione }
  /** Una domanda a parte su una conversazione: non vi resta. */
  | { tipo: "a-parte"; idRichiesta: string; idConversazione: string; domanda: string }
  /** Le risposte del proprietario alle domande che Claude ha posto in una conversazione. */
  | { tipo: "rispondi-domande"; idConversazione: string; idDomande: string; risposta: RispostaAlleDomande }
  | { tipo: "interrompi"; idConversazione: string }
  | { tipo: "chiudi-conversazione"; idConversazione: string }
  /** Un'azione della Home in questo ambiente, nella cartella di un suo argomento. */
  | { tipo: "azione"; idRichiesta: string; idArgomento: string; azione: AzioneInAmbiente }
  /** Un'azione di un progetto in una sua cartella collegata, in questo ambiente (ADR 0050). */
  | { tipo: "azione-in-cartella"; idRichiesta: string; cartella: string; azione: AzioneInAmbiente }
  /** Il terminale di un progetto di questo ambiente. */
  | ComandoTerminale
  /** L'anteprima dell'applicazione di un progetto di questo ambiente. */
  | ComandoAnteprima
  /** L'applicazione di un progetto di questo ambiente: avviarla, fermarla, sapere com'è. */
  | ComandoApplicazione
  /** I file di un progetto di questo ambiente, per il pannello File: solo lettura. */
  | ComandoFile
  /** I progetti di questo ambiente e la memoria, per il lavoro offline, e le conferme della consegna (ADR 0056). */
  | ComandoOffline;

/** Dal centro al nodo. */
export type MessaggioCentro =
  /** Il nodo è registrato: il suo ambiente è attivo. */
  | {
      tipo: "accolto";
      nome: string;
      /** Vero se il centro ha preso il segreto nuovo del nodo. */
      segretoCambiato?: true;
      /**
       * L'indirizzo da cui il centro si raggiunge da Internet, sulla sua porta solo per i nodi (ADR 0065):
       * il nodo lo ricorda e lo prova quando quello di sempre non risponde. Se manca, non c'è.
       */
      daFuori?: string;
    }
  /** Il nodo non è ancora registrato: aspetta il consenso del proprietario. */
  | { tipo: "in-attesa"; codice: string }
  | { tipo: "rifiutato"; motivo: string }
  /**
   * Il centro accetta solo collegamenti cifrati, e questo non lo è: il nodo non viene ascoltato.
   * Non è un rifiuto del nodo: con il collegamento cifrato sarà accolto.
   */
  | { tipo: "solo-cifrato" }
  /** L'indirizzo del centro da Internet è cambiato (ADR 0065): se manca, non ce n'è più. */
  | { tipo: "da-fuori"; indirizzo?: string }
  | ComandoPerNodo;

/** Un ambiente come lo vede l'interfaccia. */
export interface Ambiente {
  id: string;
  nome: string;
  descrizione: string;
  sistema: string;
  /** Cartella in cui nascono le cartelle dei progetti nuovi. */
  radiceProgetti: string;
  /** Vero quando il suo nodo è collegato al centro. */
  attivo: boolean;
  /** Vero per l'ambiente in cui gira il centro stesso. */
  delCentro: boolean;
  /** La versione di Shinka in funzione lì, in breve. Manca se non è scritta, o se il nodo è spento. */
  versione?: string;
  /** Vero se il nodo è collegato con una versione che non è quella del centro, o senza dire quale. */
  indietro?: boolean;
  /** Vero se il nodo sa cambiare versione da solo quando il centro glielo chiede. */
  siAggiorna?: boolean;
  /** Per un nodo collegato: vero se il suo collegamento con il centro è cifrato, falso se è in chiaro. */
  cifrato?: boolean;
  /** A che punto è l'aggiornamento chiesto a questo nodo, se ce n'è uno. */
  aggiornamento?: AggiornamentoDelNodo;
  /** L'indirizzo con cui il nodo raggiunge il centro, come l'ha detto l'ultima volta. */
  indirizzoDelCentro?: string;
  /** L'indirizzo da cui il nodo si è collegato, visto dal centro: dove il centro raggiunge un suo modello in rete. */
  indirizzoDelNodo?: string;
  /**
   * Il ponte per le macchine che non vedono il centro (ADR 0058), se il proprietario lo ha acceso:
   * la porta, se adesso è aperto, e perché non lo è.
   */
  ponte?: { porta: number; aperto: boolean; motivo?: string };
  /** Su Windows, per un nodo collegato che lo sa dire: se parte a ogni accesso. */
  avvioConWindows?: boolean;
  /** Su Windows, per un nodo collegato che lo sa dire: la modalità amministratore (ADR 0067). */
  amministratore?: StatoAmministratore;
  /** Per un nodo collegato che sa leggere Reddit (ADR 0069): se il suo Chrome a parte è già stato usato. */
  lettoreReddit?: { preparato: boolean };
  /** Per un nodo collegato su Windows o macOS: che cosa c'è per guidare Chrome (ADR 0063). */
  chrome?: StatoChrome;
  /** Vero se il proprietario ha acceso Chrome per Claude in questo ambiente. */
  browserDelPc?: boolean;
}

/**
 * La modalità amministratore di un nodo Windows (ADR 0067): `attivo` se il proprietario lo fa partire
 * come amministratore, `elevato` se il processo lo è adesso. Possono differire per poco: dopo il cambio,
 * finché il nodo non è ripartito.
 */
export interface StatoAmministratore {
  attivo: boolean;
  elevato: boolean;
}

/** Una modalità amministratore come la manda un nodo: solo i due vero/falso. */
export function leggiStatoAmministratore(valore: unknown): StatoAmministratore | undefined {
  if (typeof valore !== "object" || valore === null) return undefined;
  const { attivo, elevato } = valore as Record<string, unknown>;
  return typeof attivo === "boolean" && typeof elevato === "boolean" ? { attivo, elevato } : undefined;
}

/** L'aggiornamento di un nodo alla versione del centro: in corso, oppure non riuscito. */
export type AggiornamentoDelNodo =
  | { stato: "in-corso"; versione: string }
  | { stato: "non-riuscito"; versione: string; motivo: string };

/** Un nodo che chiede di collegarsi e aspetta il consenso del proprietario. */
export interface RichiestaCollegamento {
  id: string;
  nome: string;
  descrizione: string;
  sistema: string;
  /** Lo stesso codice compare sul nodo: se coincidono, è davvero quella macchina. */
  codice: string;
  quando: string;
}

export interface StatoAmbienti {
  ambienti: Ambiente[];
  richieste: RichiestaCollegamento[];
  /** L'indirizzo da cui i nodi raggiungono il centro da Internet, se c'è (ADR 0065): la pagina lo propone per un ambiente nuovo. */
  daFuori?: string;
}

/** Com'è finito un comando che il nodo ha eseguito con una credenziale data al suo ambiente (ADR 0062). */
export type EsitoSuHost =
  | { esito: "eseguito"; codice: number | null; uscita: string; errori: string; scaduto: boolean; durataMs: number; impronta: string }
  | { esito: "rifiutato" | "fallito"; motivo: string };
