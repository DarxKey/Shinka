import { IconaRiquadri } from "./Affianca.tsx";
import { BarraSinistra, pagineDelleEstensioni, useEtichette } from "./Interfaccia.tsx";

/** Le etichette che le pagine delle estensioni mettono accanto a un progetto o a un argomento (ADR 0057). */
function EtichetteEstensioni({ id }: { id: string }): ReactNode {
  const etichette = useEtichette(id);
  return etichette.map((una) => (
    <span key={una.estensione} className="etichetta-estensione" title={`Dall'estensione «${una.estensione}»`}>
      {una.testo}
    </span>
  ));
}
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { VoceProgetto } from "../../src/protocollo/progetti.ts";
import { eliminaProgetto, fissaProgetto, rinominaProgetto } from "./api.ts";
import { leggiModoGruppi, leggiModoOrdine, raggruppaProgetti, scriviModoGruppi, scriviModoOrdine, type ModoGruppi, type ModoOrdine } from "./barra.ts";
import { MenuAspetto } from "./Aspetto.tsx";
import { condizioneInParole, filtraArgomenti, giornoInBreve, vaultInBreve } from "./descrivi.ts";
import type { Quadro } from "./Quadro.tsx";
import { frammentoDi, type Vista } from "./vista.ts";

export interface ProprietaLaterale {
  sfondi: ReactNode;
  vista: Vista;
  quadro: Quadro;
  /** Quante skill sono nate o cambiate da quando il proprietario ha guardato la loro pagina. */
  skillNuove: number;
  /** Sugli schermi stretti la barra sta fuori dallo schermo finché non viene aperta. */
  aperta: boolean;
  /** Il proprietario ha scelto una voce: sugli schermi stretti la barra si richiude. */
  allaScelta: () => void;
  pannelloAmbientiAperto: boolean;
  alClicAmbienti: () => void;
  /** Apre la palette dei comandi. */
  alVaiA: () => void;
  allUscita: () => void;
}

/** Da quanti argomenti archiviati in su compare il campo per cercarli. */
const ARGOMENTI_PER_CERCARE = 6;

/**
 * La barra laterale: il campo per cercare, la Home con i suoi argomenti archiviati, poi i progetti
 * con il loro ambiente e la loro condizione, che hanno tutto lo spazio che resta. In fondo il
 * menu delle pagine (memoria, skill, vault, impostazioni…), che si apre con la sua icona.
 */
export function Laterale(proprieta: ProprietaLaterale): ReactNode {
  const { vista, quadro, aperta, allaScelta } = proprieta;
  const progetti = quadro.progetti?.progetti;
  const archiviati = quadro.argomenti?.archiviati ?? [];
  const [cercato, setCercato] = useState("");
  const [argomentiAperti, setArgomentiAperti] = useState(false);
  const trovati = filtraArgomenti(archiviati, cercato);
  // Chi sta rileggendo un argomento archiviato lo vede nell'elenco, anche se lo aveva richiuso.
  const elencoAperto = argomentiAperti || vista.tipo === "argomento";
  // Se una chat parallela della Home aspetta il proprietario, la Home aspetta te.
  const condizioneHome = quadro.home?.complessiva ?? quadro.home?.condizione ?? "fermo";
  const [modo, setModo] = useState<ModoGruppi>(leggiModoGruppi);
  const [ordine, setOrdine] = useState<ModoOrdine>(leggiModoOrdine);
  const gruppi = progetti === undefined ? [] : raggruppaProgetti(progetti, modo, ordine);

  return (
    <nav className={aperta ? "laterale aperta" : "laterale"} aria-label="Home e progetti">
      <div className="marchio">
        Shinka
        <button type="button" className="discreto mini vai-a" title="Vai a un progetto, un argomento o una pagina (Ctrl+K)" onClick={proprieta.alVaiA}>
          Vai a… <kbd>Ctrl K</kbd>
        </button>
      </div>

      <CampoCerca allaScelta={allaScelta} />
      <div className="viste-lavoro">
        {(["attivita", "riquadri"] as const).map((tipo) =>
          <a key={tipo} href={frammentoDi({ tipo })} onClick={allaScelta} aria-current={vista.tipo === tipo ? "page" : undefined}>
            {tipo === "attivita" ? <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <path d="M2 3h4v11H2zM8 3h4v15H8zM14 3h4v7h-4z" />
            </svg> : <IconaRiquadri />}
            {tipo === "attivita" ? "Attività" : "Riquadri"}
          </a>)}
      </div>

      <a
        className={`voce ${condizioneHome}${vista.tipo === "home" ? " attuale" : ""}`}
        href={frammentoDi({ tipo: "home" })}
        aria-current={vista.tipo === "home" ? "page" : undefined}
        onClick={allaScelta}
      >
        <span className="nome"><IconaPagina tipo="home" />Home</span>
        {/* Come per i progetti: si vede da qui se la Home lavora o se aspetta una risposta. */}
        {condizioneHome !== "fermo" && (
          <span className="dettaglio">
            <span className="condizione">{condizioneInParole(condizioneHome)}</span>
          </span>
        )}
      </a>

      {archiviati.length > 0 && (
        <details
          className="argomenti"
          open={elencoAperto}
          onToggle={(evento) => setArgomentiAperti(evento.currentTarget.open)}
        >
          <summary>Argomenti archiviati ({archiviati.length})</summary>
          {archiviati.length >= ARGOMENTI_PER_CERCARE && (
            <input
              type="search"
              aria-label="Cerca tra gli argomenti archiviati"
              placeholder="Cerca…"
              value={cercato}
              onChange={(evento) => setCercato(evento.target.value)}
            />
          )}
          <div className="elenco-argomenti">
            {trovati.length === 0 && <p className="tenue">Nessun argomento corrisponde.</p>}
            {trovati.map((argomento) => {
              const attuale = vista.tipo === "argomento" && vista.id === argomento.id;
              return (
                <a
                  key={argomento.id}
                  className={attuale ? "voce attuale" : "voce"}
                  href={frammentoDi({ tipo: "argomento", id: argomento.id })}
                  aria-current={attuale ? "page" : undefined}
                  title={argomento.riassunto === "" ? undefined : argomento.riassunto}
                  onClick={allaScelta}
                >
                  <span className="nome">
                    {argomento.titolo}
                    <EtichetteEstensioni id={argomento.id} />
                  </span>
                  <span className="dettaglio">{giornoInBreve(argomento.archiviatoIl)}</span>
                </a>
              );
            })}
          </div>
        </details>
      )}

      <div className="testa-progetti">
        <h2>Progetti</h2>
        <a
          className={vista.tipo === "nuovo-progetto" ? "nuovo-progetto attuale" : "nuovo-progetto"}
          href={frammentoDi({ tipo: "nuovo-progetto" })}
          aria-label="Nuovo progetto"
          title="Nuovo progetto"
          onClick={allaScelta}
        >
          +
        </a>
      </div>
      {(progetti?.length ?? 0) > 1 && (
        <div className="scelte-progetti">
          <select
            aria-label="Raggruppa i progetti"
            title="Raggruppa i progetti"
            value={modo}
            onChange={(evento) => {
              const scelto = evento.target.value as ModoGruppi;
              setModo(scelto);
              scriviModoGruppi(scelto);
            }}
          >
            <option value="nessuno">Tutti</option>
            <option value="ambiente">Per ambiente</option>
            <option value="stato">Per stato</option>
          </select>
          <select
            aria-label="Ordina i progetti"
            title="Ordina i progetti"
            value={ordine}
            onChange={(evento) => {
              const scelto = evento.target.value as ModoOrdine;
              setOrdine(scelto);
              scriviModoOrdine(scelto);
            }}
          >
            <option value="ultimo-messaggio">Ultimo messaggio</option>
            <option value="creazione">Creazione</option>
            <option value="nome">Nome</option>
          </select>
        </div>
      )}
      <div className="elenco-progetti">
        {progetti === undefined && <p className="tenue">Carico…</p>}
        {progetti?.length === 0 && (
          <p className="tenue">Ancora nessuno. Chiedi un lavoro lungo alla Home: ti proporrà un progetto. Oppure creane uno da te, con il «+» qui sopra.</p>
        )}
        {gruppi.map((gruppo, posizione) => (
          <div key={gruppo.titolo ?? posizione} className="gruppo-progetti" role="group" aria-label={gruppo.titolo ?? "Progetti"}>
            {gruppo.titolo !== undefined && <h3 className="titolo-gruppo">{gruppo.titolo}</h3>}
            {gruppo.progetti.map((progetto) => (
              <VoceProgettoLaterale
                key={progetto.id}
                progetto={progetto}
                attuale={vista.tipo === "progetto" && vista.id === progetto.id}
                allaScelta={allaScelta}
              />
            ))}
          </div>
        ))}
      </div>

      <BarraSinistra />
      <MenuAspetto sfondi={proprieta.sfondi} />
      <div className="piede">
        <div className="piede-destra">
          <MenuPagine
            vista={vista}
            quadro={quadro}
            skillNuove={proprieta.skillNuove}
            allaScelta={allaScelta}
            ambientiAperti={proprieta.pannelloAmbientiAperto}
            alClicAmbienti={proprieta.alClicAmbienti}
          />
          <button type="button" className="discreto" onClick={proprieta.allUscita}>
            Esci
          </button>
        </div>
      </div>
    </nav>
  );
}

/** Il campo per cercare nelle conversazioni: con Invio apre la pagina Cerca con le parole scritte. */
function CampoCerca({ allaScelta }: { allaScelta: () => void }): ReactNode {
  const [parole, setParole] = useState("");
  return (
    <form
      className="cerca-laterale"
      role="search"
      onSubmit={(evento) => {
        evento.preventDefault();
        window.location.hash = frammentoDi({ tipo: "cerca", parole });
        setParole("");
        allaScelta();
      }}
    >
      <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        <circle cx="8.5" cy="8.5" r="5.5" />
        <path d="M12.5 12.5l4.5 4.5" />
      </svg>
      <input
        type="search"
        enterKeyHint="search"
        aria-label="Cerca nelle conversazioni"
        placeholder="Cerca"
        value={parole}
        onChange={(evento) => setParole(evento.target.value)}
      />
    </form>
  );
}

/** Le pagine che non sono conversazioni, in un menu che si apre dall'icona in fondo alla barra. */
function MenuPagine({
  vista,
  quadro,
  skillNuove,
  allaScelta,
  ambientiAperti,
  alClicAmbienti,
}: {
  vista: Vista;
  quadro: Quadro;
  skillNuove: number;
  allaScelta: () => void;
  ambientiAperti: boolean;
  alClicAmbienti: () => void;
}): ReactNode {
  const menu = useRef<HTMLDetailsElement>(null);
  const [aperto, setAperto] = useState(false);
  // Si richiude con un tocco fuori o con Esc, come gli altri menu.
  useEffect(() => {
    if (!aperto) return;
    const chiudi = (): void => menu.current?.removeAttribute("open");
    const fuori = (evento: PointerEvent): void => {
      if (!menu.current?.contains(evento.target as Node)) chiudi();
    };
    const tasto = (evento: KeyboardEvent): void => {
      if (evento.key === "Escape") chiudi();
    };
    document.addEventListener("pointerdown", fuori);
    document.addEventListener("keydown", tasto);
    return () => {
      document.removeEventListener("pointerdown", fuori);
      document.removeEventListener("keydown", tasto);
    };
  }, [aperto]);

  const voci = quadro.memoria?.voci.length;
  const skill = quadro.skill?.skill.length;
  const estensioni = quadro.estensioni?.estensioni.length;
  const vault = vaultInBreve(quadro.vault);
  const pagine: { vista: Vista; nome: string; accanto?: ReactNode }[] = [
    { vista: { tipo: "programmati" }, nome: "Programmati" },
    { vista: { tipo: "uso" }, nome: "Uso" },
    { vista: { tipo: "archiviazione" }, nome: "Archiviazione" },
    { vista: { tipo: "elaborati" }, nome: "Elaborati" },
    { vista: { tipo: "memoria" }, nome: "Memoria", accanto: voci !== undefined && <span className="quanti">{voci}</span> },
    {
      vista: { tipo: "skill" },
      nome: "Skill",
      accanto:
        skillNuove > 0 ? (
          <span className="novita" aria-label={`${skillNuove} nuove o cambiate`}>
            {skillNuove === 1 ? "1 novità" : `${skillNuove} novità`}
          </span>
        ) : (
          skill !== undefined && <span className="quanti">{skill}</span>
        ),
    },
    { vista: { tipo: "estensioni" }, nome: "Estensioni", accanto: estensioni !== undefined && <span className="quanti">{estensioni}</span> },
    { vista: { tipo: "vault" }, nome: "Vault", accanto: vault !== undefined && <span className="quanti">{vault}</span> },
    { vista: { tipo: "impostazioni" }, nome: "Impostazioni" },
    { vista: { tipo: "sicurezza" }, nome: "Sicurezza" },
    { vista: { tipo: "presentazione" }, nome: "Presentazione" },
    // Le pagine delle estensioni dell'interfaccia (ADR 0054).
    ...pagineDelleEstensioni(quadro, "menu").map((una) => ({ vista: { tipo: "interfaccia" as const, id: una.id, pagina: una.pagina }, nome: una.titolo })),
  ];
  const suUnaPagina = pagine.some((pagina) => pagina.vista.tipo === vista.tipo);
  const attivi = quadro.ambienti?.ambienti.filter((ambiente) => ambiente.attivo).length ?? 0;
  const totale = quadro.ambienti?.ambienti.length ?? 0;
  // Un nodo che chiede di collegarsi aspetta il proprietario: l'icona lo segnala.
  const richieste = quadro.ambienti?.richieste.length ?? 0;
  const segnale = skillNuove > 0 || richieste > 0;

  return (
    <details ref={menu} className="menu-pagine" onToggle={(evento) => setAperto(evento.currentTarget.open)}>
      <summary
        className={suUnaPagina ? "attuale" : undefined}
        aria-label={richieste > 0 ? "Pagine: un ambiente chiede di collegarsi" : skillNuove > 0 ? "Pagine: ci sono skill nuove" : "Pagine"}
        title="Ambienti, programmati, uso, memoria, skill, vault, impostazioni…"
      >
        <svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M4 3h12v14H4zM7 7h6M7 10h6M7 13h3" strokeLinejoin="round" strokeLinecap="round" />
        </svg>
        {segnale && <span className="pallino" aria-hidden="true" />}
      </summary>
      <div className="voci-pagine">
        <button
          type="button"
          className={ambientiAperti ? "voce attuale" : "voce"}
          aria-expanded={ambientiAperti}
          onClick={() => {
            menu.current?.removeAttribute("open");
            alClicAmbienti();
          }}
        >
          <span className="nome"><IconaPagina tipo="ambiente" />Ambienti</span>
          {richieste > 0 ? (
            <span className="novita" aria-label={`${richieste} richieste di collegamento in attesa`}>
              {richieste === 1 ? "1 richiesta" : `${richieste} richieste`}
            </span>
          ) : (
            quadro.ambienti !== undefined && (
              <span className="quanti" aria-label={`${attivi} attivi su ${totale}`}>
                {attivi}/{totale}
              </span>
            )
          )}
        </button>
        {pagine.map((pagina) => {
          const attuale = frammentoDi(pagina.vista) === frammentoDi(vista);
          return (
            <a
              key={frammentoDi(pagina.vista)}
              className={attuale ? "voce attuale" : "voce"}
              href={frammentoDi(pagina.vista)}
              aria-current={attuale ? "page" : undefined}
              onClick={() => {
                menu.current?.removeAttribute("open");
                allaScelta();
              }}
            >
              <span className="nome"><IconaPagina tipo={pagina.vista.tipo} />{pagina.nome}</span>
              {pagina.accanto}
            </a>
          );
        })}
      </div>
    </details>
  );
}

/** Un progetto nella barra: il collegamento, e il menu per fissarlo, rinominarlo o eliminarlo. */
function VoceProgettoLaterale({ progetto, attuale, allaScelta }: { progetto: VoceProgetto; attuale: boolean; allaScelta: () => void }): ReactNode {
  const [inRinomina, setInRinomina] = useState<string>();
  const [elimina, setElimina] = useState(false);
  // Eliminando, anche la cartella con i file: la scelta parte spuntata, e si toglie per tenerli.
  const [conLaCartella, setConLaCartella] = useState(true);
  const [errore, setErrore] = useState<string>();
  const [lavoro, setLavoro] = useState(false);
  const chiudiMenu = (evento: { currentTarget: HTMLElement }): void => evento.currentTarget.closest("details")?.removeAttribute("open");
  const fai = async (azione: () => Promise<void>): Promise<boolean> => {
    setLavoro(true);
    setErrore(undefined);
    try {
      await azione();
      return true;
    } catch (causa) {
      setErrore(causa instanceof Error ? causa.message : "Non è riuscito.");
      return false;
    } finally {
      setLavoro(false);
    }
  };
  return (
    <div className="riga-progetto">
      {inRinomina === undefined ? (
        <a
          className={`voce ${progetto.condizione}${attuale ? " attuale" : ""}`}
          href={frammentoDi({ tipo: "progetto", id: progetto.id })}
          aria-current={attuale ? "page" : undefined}
          onClick={allaScelta}
        >
          <span className="nome">
            {progetto.nome}
            {progetto.diShinka === true && <span className="etichetta-shinka">questa Shinka</span>}
            <EtichetteEstensioni id={progetto.id} />
          </span>
          <span className="dettaglio">
            <span className="ambiente">{progetto.nomeAmbiente}</span>
            <span className="condizione">{condizioneInParole(progetto.condizione)}</span>
          </span>
        </a>
      ) : (
        <form
          className="rinomina-progetto"
          onSubmit={(evento) => {
            evento.preventDefault();
            if (inRinomina.trim() === "") return;
            void fai(() => rinominaProgetto(progetto.id, inRinomina)).then((riuscito) => riuscito && setInRinomina(undefined));
          }}
        >
          <input
            aria-label={`Nuovo nome di ${progetto.nome}`}
            value={inRinomina}
            maxLength={60}
            autoFocus
            disabled={lavoro}
            onChange={(evento) => setInRinomina(evento.target.value)}
            onKeyDown={(evento) => {
              if (evento.key === "Escape") setInRinomina(undefined);
            }}
          />
          <button type="submit" className="mini approva" disabled={lavoro || inRinomina.trim() === ""}>
            Salva
          </button>
        </form>
      )}
      {inRinomina === undefined && (
        <details className="menu-progetto">
          <summary aria-label={`Altro su ${progetto.nome}`} title="Fissa, rinomina, elimina">
            ⋯
          </summary>
          <div className="voci-esporta">
            <button
              type="button"
              onClick={(evento) => {
                chiudiMenu(evento);
                void fai(() => fissaProgetto(progetto.id, progetto.fissato !== true));
              }}
            >
              {progetto.fissato === true ? "Togli dalla cima" : "Fissa in cima"}
            </button>
            <button
              type="button"
              onClick={(evento) => {
                chiudiMenu(evento);
                setInRinomina(progetto.nome);
              }}
            >
              Rinomina
            </button>
            {progetto.diShinka !== true && (
              <button
                type="button"
                className="pericolo"
                onClick={(evento) => {
                  chiudiMenu(evento);
                  setElimina(true);
                }}
              >
                Elimina…
              </button>
            )}
          </div>
        </details>
      )}
      {elimina && (
        <div className="conferma-annulla" role="alertdialog" aria-label={`Eliminare ${progetto.nome}`}>
          <p>
            «{progetto.nome}» sparisce da Shinka con la sua conversazione. Se sta lavorando si ferma, e con lui l'applicazione, il terminale e i comandi in background. Non si torna indietro.
          </p>
          <label className="con-la-cartella">
            <input type="checkbox" checked={conLaCartella} disabled={lavoro} onChange={(evento) => setConLaCartella(evento.target.checked)} />
            <span>
              Elimina anche la cartella con i file
              <br />
              <code>{progetto.cartella}</code> <span className="tenue">in {progetto.nomeAmbiente}</span>
            </span>
          </label>
          <div className="pulsanti">
            <button
              type="button"
              className="mini pericolo"
              disabled={lavoro}
              onClick={() =>
                void fai(async () => {
                  const cartella = await eliminaProgetto(progetto.id, conLaCartella);
                  // Il progetto non c'è più, ma la cartella è rimasta: lo si dice, perché va tolta a mano.
                  if (cartella !== undefined && !cartella.riuscita) window.alert(cartella.testo);
                }).then((riuscito) => {
                  if (!riuscito) return;
                  setElimina(false);
                  if (attuale) window.location.hash = frammentoDi({ tipo: "home" });
                })
              }
            >
              Elimina
            </button>
            <button type="button" className="mini discreto" disabled={lavoro} onClick={() => setElimina(false)}>
              No
            </button>
          </div>
        </div>
      )}
      {errore !== undefined && <p className="errore">{errore}</p>}
    </div>
  );
}

const icone: Partial<Record<Vista["tipo"], string>> = {
  home: "M3 9 10 3l7 6v8h-5v-5H8v5H3z",
  ambiente: "M2 3h16v11H2zM10 14v3m-4 0h8",
  programmati: "M3 5h14v12H3zM6 3v4m8-4v4M3 9h14m-11 4h3",
  uso: "M3 3v14h14M7 13V9m4 4V5m4 8v-3",
  archiviazione: "M2 4h16v4H2zM4 8v9h12V8m-8 4h4",
  elaborati: "M4 2h8l4 4v12H4zM12 2v5h4M7 11h6m-6 3h4",
  memoria: "M3 4q4-2 7 1 3-3 7-1v12q-4-2-7 1-3-3-7-1zM10 5v12",
  skill: "m10 2 2 6 6 2-6 2-2 6-2-6-6-2 6-2z",
  estensioni: "M3 4h5a2 2 0 0 1 4 0h4v5a2 2 0 0 1 0 4v4H3v-4a2 2 0 0 0 0-4z",
  vault: "M4 8h12v10H4zM6 8V6a4 4 0 1 1 8 0v2m-4 4v2",
  impostazioni: "M2 6h4m4 0h8M2 14h8m4 0h4M6 4h4v4H6zm4 8h4v4h-4z",
  sicurezza: "M10 2 3 5v4q0 6 7 9 7-3 7-9V5zM7 10l2 2 4-5",
  presentazione: "M2 3h16v11H2zm8 11v4m-3 0 3-4 3 4M8 6l4 2-4 3z",
};

function IconaPagina({ tipo }: { tipo: Vista["tipo"] }): ReactNode {
  return <svg className="icona-pagina" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor"
    strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={icone[tipo] ?? "M3 3h14v14H3zM3 7h14"} />
  </svg>;
}
