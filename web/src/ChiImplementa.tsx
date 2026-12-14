/**
 * Chi implementa gli incarichi di un progetto, nella scheda della sessione (ADR 0051): il modello a
 * cui chi guida affida l'implementazione e i suoi test. Senza, il progetto lavora con un modello solo.
 * I modelli sono quelli che gli accessi dell'ambiente danno, come nel menu del modello.
 */

import { useEffect, useState, type ReactNode } from "react";
import { IMPEGNI, type Impegno, type ModelloDisponibile } from "../../src/protocollo/impostazioni.ts";
import type { ChiImplementa as Scelta, StatoChiImplementa } from "../../src/protocollo/incarichi.ts";
import { cambiaChiImplementa, leggiChiImplementa } from "./api.ts";
import { MODELLI_NOTI, NOMI_IMPEGNI } from "./Controlli.tsx";
import { MenuDelModello } from "./MenuDelModello.tsx";
import { gruppiDiModelli, nomeDelModello } from "./motori.ts";

export function ChiImplementa({ idProgetto, modelli }: { idProgetto: string; modelli: readonly ModelloDisponibile[] | undefined }): ReactNode {
  const [stato, setStato] = useState<StatoChiImplementa>();
  const [bozza, setBozza] = useState<Scelta>();
  const [lavoro, setLavoro] = useState(false);
  const [errore, setErrore] = useState<string>();

  useEffect(() => {
    leggiChiImplementa(idProgetto)
      .then(setStato)
      .catch(() => setStato(undefined));
  }, [idProgetto]);

  const salva = (scelta: Scelta | null): void => {
    setLavoro(true);
    setErrore(undefined);
    cambiaChiImplementa(idProgetto, scelta)
      .then((nuovo) => {
        setStato(nuovo);
        setBozza(undefined);
      })
      .catch((causa: unknown) => setErrore(causa instanceof Error ? causa.message : "Non è riuscito."))
      .finally(() => setLavoro(false));
  };

  if (stato === undefined) return null;
  const elenco = modelli ?? MODELLI_NOTI;
  const gruppi = gruppiDiModelli(elenco);
  const scelto = stato.chiImplementa;
  const descrivi = (scelta: Scelta): string =>
    `${nomeDelModello(gruppi, scelta.motore, scelta.modello)}${scelta.impegno === undefined ? "" : ` · effort ${NOMI_IMPEGNI[scelta.impegno].toLowerCase()}`}`;

  if (bozza !== undefined) {
    return (
      <div className="chi-implementa">
        <h4>Chi implementa</h4>
        <Profili scelta={bozza} elenco={elenco} disattivo={lavoro} cambia={setBozza} />
        <div className="pulsanti">
          <button type="button" className="mini approva" disabled={lavoro} onClick={() => salva(bozza)}>
            {lavoro ? "Salvo…" : "Salva"}
          </button>
          <button type="button" className="mini discreto" disabled={lavoro} onClick={() => setBozza(undefined)}>
            Annulla
          </button>
        </div>
        {errore !== undefined && (
          <p className="errore" role="alert">
            {errore}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="chi-implementa">
      <h4>Chi implementa</h4>
      {scelto === undefined ? (
        <p className="tenue">Nessuno: il progetto lavora con un modello solo.</p>
      ) : (
        <p>
          {scelto.routing ? <>
            <strong>Routing automatico</strong><br />
            Semplice · {descrivi(scelto.routing.semplice)}<br />
            Ordinario · {descrivi(scelto)}<br />
            Complesso · {descrivi(scelto.routing.complesso)}
          </> : <strong>{descrivi(scelto)}</strong>}
          <br />
          <span className="tenue">Il modello del progetto pianifica e controlla, e affida a questo l'implementazione con i suoi test.</span>
        </p>
      )}
      <div className="pulsanti">
        <button type="button" className="mini discreto" disabled={lavoro} onClick={() => setBozza(scelto ?? {})}>
          {scelto === undefined ? "Scegli chi implementa" : "Cambia"}
        </button>
        {scelto !== undefined && (
          <button type="button" className="mini discreto" disabled={lavoro} onClick={() => salva(null)}>
            Un modello solo
          </button>
        )}
      </div>
      {errore !== undefined && (
        <p className="errore" role="alert">
          {errore}
        </p>
      )}
    </div>
  );
}

/**
 * Chi implementa, scelto nella scheda di un progetto che nasce: una casella per affidare
 * l'implementazione a un altro modello, e allora il modello e il suo effort, tra quelli
 * dell'ambiente scelto. Senza la casella il progetto lavora con un modello solo.
 */
export function SceltaChiImplementa({
  modelli,
  scelta,
  disattivo,
  alCambio,
}: {
  modelli: readonly ModelloDisponibile[] | undefined;
  scelta: Scelta | undefined;
  disattivo: boolean;
  alCambio: (scelta: Scelta | undefined) => void;
}): ReactNode {
  const elenco = modelli ?? MODELLI_NOTI;
  return (
    <div className="chi-implementa scelta-chi-implementa">
      <label className="spunta">
        <input type="checkbox" checked={scelta !== undefined} disabled={disattivo} onChange={(evento) => alCambio(evento.target.checked ? {} : undefined)} />
        Affida l'implementazione a un altro modello
      </label>
      {scelta === undefined ? (
        <div className="tenue">Il progetto lavora con un modello solo. Lo puoi scegliere anche dopo, dalla scheda della sessione.</div>
      ) : (
        <>
          <Profili scelta={scelta} elenco={elenco} disattivo={disattivo} cambia={alCambio} />
          <div className="tenue">Il modello del progetto pianifica e controlla, e affida a questo l'implementazione con i suoi test.</div>
        </>
      )}
    </div>
  );
}

interface ProprietaProfili {
  scelta: Scelta;
  elenco: readonly ModelloDisponibile[];
  disattivo: boolean;
  cambia: (scelta: Scelta) => void;
}

function Profili({ scelta, elenco, disattivo, cambia }: ProprietaProfili): ReactNode {
  const { routing, ...base } = scelta;
  const campi = { elenco, disattivo };
  return <>
    <label className="spunta">
      <input type="checkbox" checked={!!routing} disabled={disattivo}
        onChange={() => cambia(routing ? base : { ...base, routing: { semplice: base, complesso: base } })} />
      Routing automatico per incarico
    </label>
    {routing && <>
      <p className="tenue">Shinka sceglie in base al testo e ai file. Puoi usare modelli di motori diversi.</p>
      <strong>Semplice · refusi, traduzioni e documentazione breve</strong>
      <Profilo {...campi} suffisso=" semplice" scelta={routing.semplice} cambia={(semplice) => cambia({ ...base, routing: { ...routing, semplice } })} />
      <strong>Ordinario · gli altri incarichi</strong>
    </>}
    <Profilo {...campi} suffisso={routing ? " ordinario" : ""} scelta={base}
      cambia={(nuova) => cambia(routing ? { ...nuova, routing } : nuova)} />
    {routing && <>
      <strong>Complesso · sicurezza, migrazioni, refactoring o lavori estesi</strong>
      <Profilo {...campi} suffisso=" complesso" scelta={routing.complesso} cambia={(complesso) => cambia({ ...base, routing: { ...routing, complesso } })} />
    </>}
  </>;
}

function Profilo({ scelta, elenco, disattivo, cambia: alCambio, suffisso }: ProprietaProfili & { suffisso: string }): ReactNode {
  const gruppo = gruppiDiModelli(elenco).find((voce) => voce.motore === undefined || voce.motore === scelta?.motore);
  const impegni = gruppo?.modelli.find((voce) => voce.valore === scelta?.modello)?.impegni ?? IMPEGNI;
  return (
    <div className="scelte">
      <MenuDelModello
        etichetta={"Modello di chi implementa" + suffisso}
        modelli={elenco}
        motore={scelta.motore}
        modello={scelta.modello}
        disattivo={disattivo}
        allaScelta={({ motore, modello }) => {
          const { impegno } = scelta;
          alCambio({
            ...(motore === undefined ? (scelta.motore === undefined ? {} : { motore: scelta.motore }) : { motore }),
            ...(modello === null ? {} : { modello }),
            ...(impegno === undefined ? {} : { impegno }),
          });
        }}
      />
      <select
        aria-label={"Effort di chi implementa" + suffisso}
        value={scelta.impegno ?? ""}
        disabled={disattivo}
        onChange={(evento) => {
          const { impegno: _, ...resto } = scelta;
          alCambio(evento.target.value === "" ? resto : { ...resto, impegno: evento.target.value as Impegno });
        }}
      >
        <option value="">Effort predefinito</option>
        {impegni.map((voce) => (
          <option key={voce} value={voce}>
            Effort: {NOMI_IMPEGNI[voce]}
          </option>
        ))}
      </select>
    </div>
  );
}
