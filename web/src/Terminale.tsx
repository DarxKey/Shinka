import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { leggiAmbienteDelTerminale, registraTerminale, scriviAmbienteDelTerminale, TERMINALE_DELLA_HOME } from "./comandi-eseguibili.ts";
import { useQuadroCorrente } from "./Quadro.tsx";
import { SeparatorePannello } from "./Pannello.tsx";
import { SCHEDE_MASSIME, type DalBrowserAlTerminale, type DalTerminaleAlBrowser } from "../../src/protocollo/terminale.ts";
import { indirizzoDelTerminale, indirizzoDelTerminaleDellaHome } from "./api.ts";
import { conCtrl } from "./descrivi.ts";

type Fase =
  | { fase: "collegamento" }
  | { fase: "aperto" }
  /** `riprova` è vero quando il terminale è ancora acceso nel suo ambiente e si è perso solo il collegamento. */
  | { fase: "chiuso"; motivo: string; riprova: boolean };

/** Il terminale è scuro in ogni tema: i colori dei programmi sono pensati per uno sfondo scuro. */
const TEMA = {
  background: "#151517",
  foreground: "#ecebe8",
  cursor: "#7ea2ff",
  cursorAccent: "#151517",
  selectionBackground: "#3a4a78",
};

/** I tasti che una tastiera da telefono non ha. */
const TASTI: { etichetta: string; nome: string; dati: string }[] = [
  { etichetta: "Esc", nome: "Esc", dati: "\x1b" },
  { etichetta: "Tab", nome: "Tab", dati: "\t" },
  { etichetta: "↑", nome: "Freccia su", dati: "\x1b[A" },
  { etichetta: "↓", nome: "Freccia giù", dati: "\x1b[B" },
  { etichetta: "←", nome: "Freccia a sinistra", dati: "\x1b[D" },
  { etichetta: "→", nome: "Freccia a destra", dati: "\x1b[C" },
  { etichetta: "^C", nome: "Interrompi il comando", dati: "\x03" },
];

/** Quante volte di seguito si riprova da soli a ricollegarsi. */
const TENTATIVI_DA_SOLI = 4;

/**
 * Il terminale del progetto: una shell nella sua cartella, nel suo ambiente. Resta accesa quando
 * questa pagina si chiude: riaprendola si ritrova ciò che è uscito nel frattempo.
 */
export function Terminale({
  idProgetto,
  nomeAmbiente,
  scheda = 1,
  allaChiusura,
  dellaHome,
}: {
  idProgetto: string;
  nomeAmbiente: string;
  scheda?: number;
  allaChiusura?: () => void;
  /** Il terminale della Home in questo ambiente (ADR 0074): allora `idProgetto` è solo il nome con cui si fa trovare. */
  dellaHome?: string;
}): ReactNode {
  const schermo = useRef<HTMLDivElement>(null);
  const [fase, setFase] = useState<Fase>({ fase: "collegamento" });
  /** Ogni cambio riapre il collegamento da capo. */
  const [giro, setGiro] = useState(0);
  const tentativi = useRef(0);
  const [ctrl, setCtrl] = useState(false);
  const ctrlAttivo = useRef(false);
  const [daSpegnere, setDaSpegnere] = useState(false);
  const scrivi = useRef<(dati: string) => void>(() => {});
  const spegni = useRef<() => void>(() => {});
  const metti = useRef<() => void>(() => {});

  useEffect(() => {
    ctrlAttivo.current = ctrl;
  }, [ctrl]);

  useEffect(() => {
    const contenitore = schermo.current;
    if (contenitore === null) return;
    setFase({ fase: "collegamento" });
    const terminale = new Terminal({
      cursorBlink: true,
      fontFamily: 'ui-monospace, "Cascadia Code", Consolas, monospace',
      fontSize: 13,
      scrollback: 5000,
      theme: TEMA,
    });
    const adatta = new FitAddon();
    terminale.loadAddon(adatta);
    terminale.open(contenitore);

    const socket = new WebSocket(dellaHome === undefined ? indirizzoDelTerminale(idProgetto, scheda) : indirizzoDelTerminaleDellaHome(dellaHome));
    let aperto = false;
    let dettoChiuso = false;
    let smontato = false;
    let ripresa: ReturnType<typeof setTimeout> | undefined;
    /** Finché è aperto, il terminale riceve i comandi lanciati dalla chat con ▶. */
    let smettiDiRicevere: () => void = () => {};
    const manda = (messaggio: DalBrowserAlTerminale): void => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(messaggio));
    };

    let misure = "";
    const misura = (): void => {
      // Nascosto dietro l'altra scheda non ha misure: si adatta quando torna in vista.
      if (contenitore.clientWidth === 0 || contenitore.clientHeight === 0) return;
      try {
        adatta.fit();
      } catch {
        return;
      }
      const nuove = `${terminale.cols}x${terminale.rows}`;
      if (!aperto || nuove === misure) return;
      misure = nuove;
      manda({ tipo: "misura", colonne: terminale.cols, righe: terminale.rows });
    };

    socket.onopen = () => {
      misura();
      manda({ tipo: "apri", colonne: terminale.cols, righe: terminale.rows });
    };
    socket.onmessage = (evento: MessageEvent<string>) => {
      const messaggio = JSON.parse(evento.data) as DalTerminaleAlBrowser;
      switch (messaggio.tipo) {
        case "aperto":
          aperto = true;
          misure = `${terminale.cols}x${terminale.rows}`;
          tentativi.current = 0;
          terminale.reset();
          terminale.write(messaggio.finora);
          setFase({ fase: "aperto" });
          smettiDiRicevere();
          // Un comando lanciato dalla chat: incollato come lo incollerebbe il proprietario (con il
          // bracketed paste, se la shell lo vuole), poi Invio.
          smettiDiRicevere = registraTerminale(idProgetto, (testo) => {
            ctrlAttivo.current = false;
            setCtrl(false);
            terminale.paste(testo);
            manda({ tipo: "scrivi", dati: "\r" });
            terminale.focus();
          });
          return;
        case "uscita":
          terminale.write(messaggio.dati);
          return;
        case "chiuso":
          smettiDiRicevere();
          aperto = false;
          dettoChiuso = true;
          setFase({ fase: "chiuso", motivo: messaggio.motivo, riprova: false });
          return;
      }
    };
    socket.onclose = () => {
      smettiDiRicevere();
      if (smontato || dettoChiuso) return;
      aperto = false;
      // Il telefono che si blocca o la rete che cade chiudono il collegamento, non il terminale.
      const daSolo = tentativi.current < TENTATIVI_DA_SOLI;
      setFase({ fase: "chiuso", motivo: "Collegamento con Shinka interrotto.", riprova: daSolo });
      if (daSolo) {
        tentativi.current += 1;
        ripresa = setTimeout(() => setGiro((n) => n + 1), 1500 * tentativi.current);
      }
    };

    const battuto = terminale.onData((dati) => {
      if (ctrlAttivo.current) {
        setCtrl(false);
        manda({ tipo: "scrivi", dati: conCtrl(dati) });
        return;
      }
      manda({ tipo: "scrivi", dati });
    });
    scrivi.current = (dati) => manda({ tipo: "scrivi", dati });
    spegni.current = () => manda({ tipo: "chiudi" });
    metti.current = () => terminale.focus();

    const osservatore = new ResizeObserver(() => misura());
    osservatore.observe(contenitore);

    return () => {
      smontato = true;
      smettiDiRicevere();
      clearTimeout(ripresa);
      osservatore.disconnect();
      battuto.dispose();
      socket.close();
      terminale.dispose();
      scrivi.current = () => {};
      spegni.current = () => {};
      metti.current = () => {};
    };
  }, [idProgetto, scheda, giro, dellaHome]);

  // La conferma di spegnimento si ritira da sola.
  useEffect(() => {
    if (!daSpegnere) return;
    const scadenza = setTimeout(() => setDaSpegnere(false), 4000);
    return () => clearTimeout(scadenza);
  }, [daSpegnere]);

  function riapri(): void {
    tentativi.current = 0;
    setGiro((n) => n + 1);
  }

  return (
    <div className="terminale">
      <div className="terminale-barra">
        <span className="tenue">
          {fase.fase === "aperto"
            ? `Shell in ${nomeAmbiente}, ${dellaHome === undefined ? "nella cartella del progetto" : "nella cartella dell'utente"}`
            : fase.fase === "collegamento"
              ? "Apro il terminale…"
              : fase.riprova
                ? `${fase.motivo} Riprovo…`
                : fase.motivo}
        </span>
        {fase.fase === "chiuso" && (
          <button type="button" className="mini" onClick={riapri}>
            Riapri
          </button>
        )}
        {fase.fase === "aperto" && (
          <button
            type="button"
            className={daSpegnere ? "mini pericolo" : "mini discreto"}
            title="Spegne la shell e ciò che vi sta girando"
            onClick={() => {
              if (!daSpegnere) {
                setDaSpegnere(true);
                return;
              }
              setDaSpegnere(false);
              spegni.current();
              allaChiusura?.();
            }}
          >
            {daSpegnere ? "Sì, spegni" : "Spegni"}
          </button>
        )}
      </div>
      <div className="terminale-schermo" ref={schermo} />
      <div className="tasti" role="toolbar" aria-label="Tasti che la tastiera del telefono non ha">
        {TASTI.slice(0, 2).map((tasto) => (
          <Tasto key={tasto.nome} {...tasto} premi={() => scrivi.current(tasto.dati)} torna={() => metti.current()} />
        ))}
        <button
          type="button"
          className={ctrl ? "tasto attivo" : "tasto"}
          aria-pressed={ctrl}
          title="Ctrl insieme al prossimo tasto"
          onPointerDown={(evento) => evento.preventDefault()}
          onClick={() => {
            setCtrl((attivo) => !attivo);
            metti.current();
          }}
        >
          Ctrl
        </button>
        {TASTI.slice(2).map((tasto) => (
          <Tasto key={tasto.nome} {...tasto} premi={() => scrivi.current(tasto.dati)} torna={() => metti.current()} />
        ))}
      </div>
    </div>
  );
}

function Tasto({
  etichetta,
  nome,
  premi,
  torna,
}: {
  etichetta: string;
  nome: string;
  premi: () => void;
  torna: () => void;
}): ReactNode {
  return (
    <button
      type="button"
      className="tasto"
      aria-label={nome}
      // Il tasto non porta via il cursore dal terminale: la tastiera del telefono resta aperta.
      onPointerDown={(evento) => evento.preventDefault()}
      onClick={() => {
        premi();
        torna();
      }}
    >
      {etichetta}
    </button>
  );
}

/** Dove questo browser ricorda quali schede di terminale ha aperto un progetto. */
const CHIAVE_SCHEDE = "shinka.terminali.";

function leggiSchede(idProgetto: string): number[] {
  try {
    const lette = JSON.parse(window.localStorage.getItem(`${CHIAVE_SCHEDE}${idProgetto}`) ?? "[1]") as unknown;
    const valide = Array.isArray(lette) ? lette.filter((uno): uno is number => Number.isInteger(uno) && uno >= 1 && uno <= SCHEDE_MASSIME) : [];
    return valide.length === 0 ? [1] : [...new Set(valide)].sort((a, b) => a - b);
  } catch {
    return [1];
  }
}

/**
 * Più terminali per un progetto, uno per scheda, ciascuno con la sua shell nella cartella del
 * progetto. Le schede aperte restano ricordate in questo browser; le shell restano accese nel loro
 * ambiente finché non si spengono.
 */
export function TerminaliDelProgetto({ idProgetto, nomeAmbiente }: { idProgetto: string; nomeAmbiente: string }): ReactNode {
  const [schede, setSchedeQui] = useState<number[]>(() => leggiSchede(idProgetto));
  const [attiva, setAttiva] = useState<number>(() => leggiSchede(idProgetto)[0] ?? 1);
  const setSchede = (nuove: number[]): void => {
    const ordinate = nuove.length === 0 ? [1] : nuove;
    setSchedeQui(ordinate);
    try {
      window.localStorage.setItem(`${CHIAVE_SCHEDE}${idProgetto}`, JSON.stringify(ordinate));
    } catch {
      // Senza memoria del browser le schede valgono finché la pagina è aperta.
    }
  };
  const nuova = (): void => {
    const libera = Array.from({ length: SCHEDE_MASSIME }, (_, indice) => indice + 1).find((numero) => !schede.includes(numero));
    if (libera === undefined) return;
    setSchede([...schede, libera].sort((a, b) => a - b));
    setAttiva(libera);
  };
  const chiusa = (numero: number): void => {
    const rimaste = schede.filter((uno) => uno !== numero);
    setSchede(rimaste);
    if (attiva === numero) setAttiva(rimaste[0] ?? 1);
  };
  return (
    <div className="terminali-del-progetto">
      <div className="schede-terminali" role="tablist" aria-label="Terminali del progetto">
        {schede.map((numero) => (
          <button key={numero} type="button" role="tab" aria-selected={attiva === numero} className={attiva === numero ? "scheda-terminale attiva" : "scheda-terminale"} onClick={() => setAttiva(numero)}>
            Terminale {numero}
          </button>
        ))}
        {schede.length < SCHEDE_MASSIME && (
          <button type="button" className="scheda-terminale nuova" aria-label="Nuovo terminale" title="Nuovo terminale" onClick={nuova}>
            +
          </button>
        )}
      </div>
      {/* Uno alla volta: tornando a una scheda la sua shell ridà ciò che è uscito nel frattempo. */}
      <Terminale key={attiva} idProgetto={idProgetto} nomeAmbiente={nomeAmbiente} scheda={attiva} {...(schede.length > 1 ? { allaChiusura: () => chiusa(attiva) } : {})} />
    </div>
  );
}

/**
 * Il terminale della Home (ADR 0074), accanto alla chat: una shell nell'ambiente scelto, dalla
 * cartella dell'utente di quella macchina. Ogni ambiente ha la sua, che resta accesa cambiando ambiente.
 */
export function TerminaleDellaHome({ allaChiusura }: { allaChiusura: () => void }): ReactNode {
  const quadro = useQuadroCorrente();
  const ambienti = quadro.ambienti?.ambienti ?? [];
  const [scelto, setScelto] = useState<string | undefined>(leggiAmbienteDelTerminale);
  // L'ambiente ricordato, se c'è ancora; altrimenti quello del centro, o il primo attivo.
  const ambiente = ambienti.find((uno) => uno.id === scelto) ?? ambienti.find((uno) => uno.delCentro) ?? ambienti.find((uno) => uno.attivo);
  const pannello = useRef<HTMLElement>(null);
  return (
    <aside className="affianco" ref={pannello} aria-label="Terminale della Home">
      <SeparatorePannello pannello={pannello} />
      <header className="affianco-testata">
        <label className="ambiente-del-terminale">
          Terminale in{" "}
          <select
            value={ambiente?.id ?? ""}
            onChange={(evento) => {
              setScelto(evento.target.value);
              scriviAmbienteDelTerminale(evento.target.value);
            }}
          >
            {ambienti.map((uno) => (
              <option key={uno.id} value={uno.id} disabled={!uno.attivo}>
                {uno.nome}
                {uno.attivo ? "" : " (spento)"}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="discreto chiudi-affianco" aria-label="Chiudi il terminale e torna alla chat" onClick={allaChiusura}>
          ×
        </button>
      </header>
      <div className="affianco-corpo">
        {ambiente === undefined ? (
          <div className="vuota-di-pannello">Carico gli ambienti…</div>
        ) : (
          <Terminale key={ambiente.id} idProgetto={TERMINALE_DELLA_HOME} nomeAmbiente={ambiente.nome} dellaHome={ambiente.id} />
        )}
      </div>
    </aside>
  );
}
