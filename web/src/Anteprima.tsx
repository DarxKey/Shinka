import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { StatoAnteprima } from "../../src/protocollo/anteprima.ts";
import { apriAnteprima, apriIndirizzo, chiudiAnteprima } from "./api.ts";
import { Applicazione } from "./Applicazione.tsx";
import { indirizzoAnteprima, indirizzoScritto } from "./descrivi.ts";

/** Una richiesta di aprire l'anteprima arrivata da fuori: il pulsante di una proposta di Claude. */
export interface RichiestaAnteprima {
  porta: number;
  percorso: string;
  /** Cambia a ogni richiesta, anche se porta e percorso sono gli stessi. */
  n: number;
}

function chiaveDellIndirizzo(idProgetto: string): string {
  return `shinka.anteprima.indirizzo.${idProgetto}`;
}

/** L'ultimo indirizzo scritto in questo progetto; prima del browser si ricordava solo la porta. */
function indirizzoRicordato(idProgetto: string): string {
  try {
    const scritto = window.localStorage.getItem(chiaveDellIndirizzo(idProgetto));
    if (scritto !== null) return scritto;
    const porta = window.localStorage.getItem(`shinka.anteprima.porta.${idProgetto}`);
    return porta === null || porta === "" ? "" : `localhost:${porta}`;
  } catch {
    return "";
  }
}

function ricordaIndirizzo(idProgetto: string, indirizzo: string): void {
  try {
    window.localStorage.setItem(chiaveDellIndirizzo(idProgetto), indirizzo);
  } catch {
    // Senza memoria del browser l'indirizzo va riscritto la prossima volta: non è grave.
  }
}

/**
 * Il browser del progetto (ADR 0085): mostra l'applicazione web del progetto, o un altro sito che
 * il suo ambiente raggiunge, attraverso Shinka, in un riquadro servito da una porta a parte. Le
 * pagine le chiede l'ambiente del progetto, non il browser del proprietario né il centro.
 */
export function Anteprima({
  idProgetto,
  nomeAmbiente,
  stato,
  richiesta,
}: {
  idProgetto: string;
  nomeAmbiente: string;
  stato: StatoAnteprima | undefined;
  richiesta: RichiestaAnteprima | undefined;
}): ReactNode {
  const [scritto, setScritto] = useState(() => indirizzoRicordato(idProgetto));
  const [inCorso, setInCorso] = useState(false);
  const [errore, setErrore] = useState<string>();
  /** Cambiando, il riquadro ricarica la pagina. */
  const [ricarica, setRicarica] = useState(0);
  const eseguita = useRef(0);

  const aperta = stato?.aperta?.idProgetto === idProgetto ? stato.aperta : undefined;
  const diUnAltro = stato?.aperta !== undefined && aperta === undefined;
  // Aperta dal pulsante dell'applicazione, o ritrovata dopo un riavvio: la barra dice che cosa mostra.
  const mostrato = aperta === undefined ? undefined : indirizzoScritto(aperta.origine, aperta.percorso);
  useEffect(() => {
    if (mostrato !== undefined) setScritto(mostrato);
  }, [mostrato]);

  async function apri(apertura: () => Promise<void>, daRicordare: string): Promise<void> {
    setErrore(undefined);
    setInCorso(true);
    try {
      await apertura();
      setRicarica((n) => n + 1);
      ricordaIndirizzo(idProgetto, daRicordare);
    } catch (causa) {
      setErrore(causa instanceof Error ? causa.message : "La pagina non si è aperta.");
    } finally {
      setInCorso(false);
    }
  }

  // Il proprietario ha premuto il pulsante di una proposta di Claude.
  useEffect(() => {
    if (richiesta === undefined || richiesta.n === eseguita.current) return;
    eseguita.current = richiesta.n;
    const { porta, percorso } = richiesta;
    void apri(() => apriAnteprima(idProgetto, porta, percorso), indirizzoScritto(`http://localhost:${porta}`, percorso));
    // Dipende solo dalla richiesta: `apri` cambia a ogni disegno ma fa sempre la stessa cosa.
  }, [richiesta]);

  function alInvio(evento: FormEvent): void {
    evento.preventDefault();
    const indirizzo = scritto.trim();
    if (indirizzo === "") {
      setErrore("Scrivi un indirizzo: la porta dell'applicazione, come 5173, oppure un sito, come 192.168.1.10:8080.");
      return;
    }
    void apri(() => apriIndirizzo(idProgetto, indirizzo), indirizzo);
  }

  async function chiudi(): Promise<void> {
    setErrore(undefined);
    try {
      await chiudiAnteprima(idProgetto);
    } catch (causa) {
      setErrore(causa instanceof Error ? causa.message : "Il browser non si è chiuso.");
    }
  }

  if (stato === undefined) return <div className="anteprima vuota-di-pannello">Carico…</div>;
  if (stato.porta === null) {
    return (
      <div className="anteprima vuota-di-pannello">
        <p>In questa installazione di Shinka l'anteprima non è accesa.</p>
      </div>
    );
  }
  const indirizzo = aperta === undefined ? undefined : indirizzoAnteprima(window.location, stato.porta, aperta.percorso);

  return (
    <div className="anteprima">
      <Applicazione idProgetto={idProgetto} nomeAmbiente={nomeAmbiente} />
      <form className="anteprima-barra" onSubmit={alInvio}>
        <label>
          <input
            type="text"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            aria-label={`Indirizzo da aprire da ${nomeAmbiente}`}
            placeholder="5173, localhost:5173 o 192.168.1.10:8080"
            maxLength={2300}
            value={scritto}
            onChange={(evento) => setScritto(evento.target.value)}
          />
        </label>
        <button type="submit" className={aperta === undefined ? "mini approva" : "mini"} disabled={inCorso || scritto.trim() === ""}>
          {inCorso ? "Apro…" : "Vai"}
        </button>
        {aperta !== undefined && indirizzo !== undefined && (
          <>
            <button type="button" className="mini" title="Ricarica la pagina" onClick={() => setRicarica((n) => n + 1)}>
              Ricarica
            </button>
            <a className="pulsante mini" href={indirizzo} target="_blank" rel="noopener noreferrer" title="Apri in un'altra scheda">
              Scheda
            </a>
            <button type="button" className="mini discreto" onClick={() => void chiudi()}>
              Chiudi
            </button>
          </>
        )}
      </form>
      {errore !== undefined && (
        <p className="errore" role="alert">
          {errore}
        </p>
      )}
      {indirizzo !== undefined && aperta !== undefined ? (
        <iframe
          key={`${aperta.origine}${aperta.percorso}#${ricarica}`}
          className="anteprima-riquadro"
          title={`Browser del progetto: ${mostrato ?? ""}`}
          src={indirizzo}
          // Il sito fa ciò che vuole dentro il riquadro, ma non porta altrove la pagina di Shinka.
          sandbox="allow-scripts allow-forms allow-same-origin allow-popups allow-modals allow-downloads"
        />
      ) : (
        <div className="vuota-di-pannello">
          <p>
            Qui vedi l'applicazione web del progetto mentre gira in «{nomeAmbiente}», o un altro sito che «{nomeAmbiente}» raggiunge.
            Avvia l'applicazione con il pulsante qui sopra, oppure scrivi nella barra una porta (5173) o un indirizzo
            (192.168.1.10:8080) e premi Vai: le pagine le chiede «{nomeAmbiente}», e arrivano qui attraverso Shinka.
          </p>
          {diUnAltro && <p className="tenue">Adesso il browser è aperto in un altro progetto: aprendolo qui prende il suo posto.</p>}
        </div>
      )}
    </div>
  );
}
