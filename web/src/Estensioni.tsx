import { conICampiNuovi } from "../../src/protocollo/interfaccia.ts";
import { useEffect, useState, type ReactNode } from "react";
import {
  contenutoInRighe,
  definizioneInChiaro,
  disponibilitaPerMotore,
  type DisponibilitaPerMotore,
  type VarianteEstensione,
  tipoInParole,
  type Estensione,
  type EstensioniDellAmbiente,
  type StatoEstensioni,
} from "../../src/protocollo/estensioni.ts";
import type { Ambiente, StatoAmbienti } from "../../src/protocollo/nodi.ts";
import { MOTORI, NOMI_MOTORI, type Motore } from "../../src/protocollo/impostazioni.ts";
import { accendiEstensione, accendiInterfaccia, esportaEstensioni, impostaUscita, importaEstensioni, decidiEstensione, guardaEstensioniDellAmbiente, mettiInRete, rimuoviEstensione, togliInterfaccia } from "./api.ts";
import { nomeDelFileDiEstensioni } from "../../src/protocollo/scambio-estensioni.ts";
import { useQuadroCorrente } from "./Quadro.tsx";
import { useSolaLettura } from "./ContestoChat.ts";
import { momentoInBreve } from "./descrivi.ts";
import type { Elemento } from "./stato.ts";
import { frammentoDi } from "./vista.ts";

type Proposta = Extract<Elemento, { tipo: "estensione" }>;

function inParole(causa: unknown, ripiego: string): string {
  return causa instanceof Error ? causa.message : ripiego;
}

/** Come si chiama, nella scheda, ciò che la definizione dice. */
const CHE_COSA_E = {
  "mcp-locale": "Che cosa viene eseguito",
  "modello-locale": "Che cosa viene eseguito",
  "mcp-remoto": "A che cosa si collega",
  plugin: "Da dove viene",
} as const;

function quantiStrumenti(strumenti: readonly string[]): string {
  return strumenti.length === 1 ? "uno strumento" : `${strumenti.length} strumenti`;
}

/** La definizione per intero, com'è: nulla di abbreviato. */
function Definizione({ estensione }: { estensione: Pick<Estensione, "definizione"> }): ReactNode {
  return <pre className="definizione-estensione">{definizioneInChiaro(estensione.definizione).join("\n")}</pre>;
}

/**
 * La scheda con cui la Home propone un'estensione: che cosa è, da dove viene, che cosa viene
 * eseguito e in quale ambiente. Finché il proprietario non conferma non viene installato né avviato
 * nulla; confermata, l'ambiente la avvia una volta, e la accende solo se parte.
 */
const PAROLE_STATO: Record<DisponibilitaPerMotore["stato"], string> = { disponibile: "sì", parziale: "in parte", "non-disponibile": "no" };

/**
 * Che cosa arriva a ciascun motore (ADR 0078): una colonna per motore, e i modelli locali, che
 * passano da Claude Code. Con gli ambienti, una riga per ambiente: dove è spenta non arriva nulla.
 */
export function TabellaMotori({ estensione, ambienti }: { estensione: Pick<Estensione, "definizione" | "contenuto" | "varianti" | "ambienti">; ambienti?: Ambiente[] }): ReactNode {
  const perMotore = disponibilitaPerMotore(estensione);
  if (perMotore === undefined) return null;
  const colonne: { chiave: string; nome: string; voce: DisponibilitaPerMotore }[] = [
    ...MOTORI.map((motore) => ({ chiave: motore, nome: NOMI_MOTORI[motore], voce: perMotore[motore] })),
    { chiave: "locale", nome: "Modelli locali", voce: perMotore.claude },
  ];
  const righe = ambienti === undefined ? [{ id: "", nome: "Ai motori", accesa: true }] : ambienti.map((uno) => ({ id: uno.id, nome: uno.nome, accesa: estensione.ambienti.some((dove) => dove.idAmbiente === uno.id && dove.accesa) }));
  return (
    <div className="tabella-motori">
      <table>
        <thead>
          <tr>
            <th scope="col">{ambienti === undefined ? "" : "Ambiente"}</th>
            {colonne.map((colonna) => (
              <th key={colonna.chiave} scope="col">
                {colonna.nome}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {righe.map((riga) => (
            <tr key={riga.id}>
              <th scope="row">{riga.nome}</th>
              {colonne.map((colonna) => (
                <td key={colonna.chiave} className={riga.accesa ? `stato-motore ${colonna.voce.stato}` : "stato-motore spenta"} title={riga.accesa ? `${colonna.voce.arriva}${colonna.voce.manca === undefined ? "" : ` · manca: ${colonna.voce.manca}`}` : "spenta in questo ambiente"}>
                  {riga.accesa ? PAROLE_STATO[colonna.voce.stato] : "spenta"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="note-motori">
        {colonne
          .filter((colonna) => colonna.chiave !== "locale")
          .map((colonna) => (
            <li key={colonna.chiave}>
              <strong>{colonna.nome}</strong>: {colonna.voce.arriva}
              {colonna.voce.manca === undefined ? "" : `; manca: ${colonna.voce.manca}`}.
            </li>
          ))}
        <li className="tenue">I modelli locali passano da Claude Code: ricevono ciò che riceve Claude.</li>
      </ul>
    </div>
  );
}

/** Le varianti per motore, riga per riga: che cosa riceve un motore al posto della definizione comune. */
function VariantiInChiaro({ varianti }: { varianti: Partial<Record<Motore, VarianteEstensione>> | undefined }): ReactNode {
  const voci = MOTORI.flatMap((motore) => {
    const variante = varianti?.[motore];
    return variante === undefined ? [] : [{ motore, variante }];
  });
  if (voci.length === 0) return null;
  return (
    <>
      {voci.map(({ motore, variante }) => (
        <div key={motore} className="voce-scheda">
          <div className="titolino">
            Per {NOMI_MOTORI[motore]} · {tipoInParole(variante.definizione.tipo)}
          </div>
          <pre className="definizione-estensione">{definizioneInChiaro(variante.definizione).join("\n")}</pre>
          {variante.contenuto !== undefined && (
            <ul className="contenuto-estensione">
              {contenutoInRighe(variante.contenuto).map((riga) => (
                <li key={riga}>{riga}</li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </>
  );
}

export function SchedaEstensione({ proposta }: { proposta: Proposta }): ReactNode {
  const solaLettura = useSolaLettura();
  const [inCorso, setInCorso] = useState<"confermata" | "annullata">();
  const [errore, setErrore] = useState<string>();

  if (proposta.esito === "annullata") {
    return <div className="riga nota">Proposta annullata: l'estensione «{proposta.nome}» non è stata installata.</div>;
  }
  if (proposta.esito === "non-partita") {
    return (
      <div className="riga avviso" role="alert">
        L'estensione «{proposta.nome}» non è partita nell'ambiente {proposta.nomeAmbiente}, e non è stata accesa
        {proposta.motivo === undefined ? "." : `: ${proposta.motivo}`}
      </div>
    );
  }
  if (proposta.esito === "accesa") {
    return (
      <div className="riga proposta decisa">
        <div className="testo">
          <div className="intestazione">
            {proposta.definizione.tipo === "modello-locale" ? "Modello locale acceso" : "Estensione accesa"}: {proposta.nome}
          </div>
          <div className="tenue">
            Nell'ambiente {proposta.nomeAmbiente}
            {proposta.strumenti !== undefined && proposta.strumenti.length > 0 && ` · ${quantiStrumenti(proposta.strumenti)}`}
          </div>
        </div>
        {proposta.definizione.tipo === "modello-locale" ? (
          <a className="pulsante" href={frammentoDi({ tipo: "impostazioni" })}>
            Impostazioni
          </a>
        ) : (
          <a className="pulsante" href={frammentoDi({ tipo: "estensioni" })}>
            Estensioni
          </a>
        )}
      </div>
    );
  }
  if (solaLettura) {
    return <div className="riga nota">Proposta di un'estensione rimasta senza risposta: «{proposta.nome}».</div>;
  }

  async function decidi(esito: "confermata" | "annullata"): Promise<void> {
    setInCorso(esito);
    setErrore(undefined);
    try {
      await decidiEstensione(proposta.chiave, esito);
    } catch (causa) {
      // Se manca solo qualcosa che si può mettere a posto, la scheda resta e lo dice.
      setErrore(inParole(causa, "Decisione non registrata."));
    } finally {
      setInCorso(undefined);
    }
  }

  const { tipo } = proposta.definizione;
  return (
    <div className="riga proposta approvazione estensione" role="group" aria-label="Estensione da confermare">
      <div className="intestazione">
        {tipo === "modello-locale"
          ? proposta.giaInElenco === true
            ? "Modello locale da accendere in un altro ambiente"
            : "Modello locale da aggiungere"
          : proposta.giaInElenco === true
            ? "Estensione da accendere in un altro ambiente"
            : "Estensione da installare"}
      </div>
      <div className="voce-scheda">
        <div className="titolino">Che cosa</div>
        <div className="titolo-sviluppo">
          {proposta.nome} <span className="tenue">· {tipoInParole(tipo)}</span>
        </div>
        <div>{proposta.descrizione}</div>
      </div>
      <div className="voce-scheda">
        <div className="titolino">Ambiente</div>
        <div>{proposta.nomeAmbiente}</div>
      </div>
      <div className="voce-scheda">
        <div className="titolino">
          {CHE_COSA_E[tipo]}
          {proposta.varianti === undefined ? "" : " · per gli altri motori"}
        </div>
        <Definizione estensione={proposta} />
      </div>
      <VariantiInChiaro varianti={proposta.varianti} />
      {tipo !== "modello-locale" && (
        <div className="voce-scheda">
          <div className="titolino">Che cosa arriva a ciascun motore</div>
          <TabellaMotori estensione={{ ...proposta, ambienti: [] }} />
        </div>
      )}
      {proposta.sostituisce !== undefined && proposta.sostituisce.length > 0 && (
        <div className="voce-scheda">
          <div className="titolino">Prende il posto di</div>
          <div>
            {proposta.sostituisce.map((nome) => (
              <code key={nome}>{nome}</code>
            ))}
          </div>
        </div>
      )}
      {proposta.contenuto !== undefined && (
        <div className="voce-scheda">
          <div className="titolino">
            Che cosa contiene
            {proposta.contenuto.nome !== undefined &&
              ` · ${proposta.contenuto.nome}${proposta.contenuto.versione === undefined ? "" : ` ${proposta.contenuto.versione}`}`}
          </div>
          <ul className="contenuto-estensione">
            {contenutoInRighe(proposta.contenuto).map((riga) => (
              <li key={riga}>{riga}</li>
            ))}
          </ul>
        </div>
      )}
      {proposta.chiavi.length > 0 && (
        <div className="voce-scheda">
          <div className="titolino">Chiavi dal vault</div>
          <div>
            {proposta.chiavi.map((chiave) => (
              <code key={chiave}>{chiave}</code>
            ))}
          </div>
        </div>
      )}
      {proposta.avvisi.length > 0 && (
        <ul className="avvisi-installazione">
          {proposta.avvisi.map((avviso) => (
            <li key={avviso}>{avviso}</li>
          ))}
        </ul>
      )}
      <div className="pulsanti">
        <button type="button" className="approva" disabled={inCorso !== undefined} onClick={() => void decidi("confermata")}>
          {inCorso === "confermata" ? "La provo…" : "Conferma"}
        </button>
        <button type="button" disabled={inCorso !== undefined} onClick={() => void decidi("annullata")}>
          Annulla
        </button>
      </div>
      <div className="tenue">
        Se confermi, l'ambiente la avvia una volta: viene accesa solo se parte. Finché non confermi non viene installato
        né avviato nulla.
      </div>
      {errore !== undefined && (
        <p className="errore" role="alert">
          {errore}
        </p>
      )}
    </div>
  );
}

export interface ProprietaPaginaEstensioni {
  menu: ReactNode;
  stato: StatoEstensioni | undefined;
  ambienti: StatoAmbienti | undefined;
}

/**
 * La pagina delle estensioni: quelle che Shinka ha nel suo elenco, con gli ambienti in cui sono
 * accese, e ciò che ogni ambiente aveva già per conto suo. Qui il proprietario le spegne, le
 * riaccende e le toglie; per aggiungerne una la chiede alla Home, che gli mostra la scheda.
 */
export function PaginaEstensioni({ menu, stato, ambienti }: ProprietaPaginaEstensioni): ReactNode {
  useEffect(() => {
    document.title = "Estensioni · Shinka";
  }, []);
  const elenco = ambienti?.ambienti ?? [];
  // I modelli locali stanno nelle Impostazioni (ADR 0072).
  const estensioni = (stato?.estensioni ?? []).filter((una) => una.definizione.tipo !== "modello-locale");
  return (
    <div className="app pagina">
      <header className="testata">
        {menu}
        <div className="titoli">
          <h1>Estensioni</h1>
          <span className="sottotitolo">Strumenti di terzi accesi nei tuoi ambienti</span>
        </div>
      </header>
      <div className="corpo-pagina">
        <div className="colonna-pagina">
          <p className="tenue">
            Codice di terzi che dà strumenti in più alle conversazioni: server MCP e plugin di Claude Code. Per aggiungerne una
            chiedila alla Home: ti mostra una scheda, e nulla viene installato finché non la confermi.
          </p>
          {stato === undefined ? (
            <p className="tenue">Carico…</p>
          ) : (
            <>
              <Sezione id="elenco" titolo="Nell'elenco di Shinka" riassunto={quanteAccese(estensioni.length, estensioni.filter((una) => una.ambienti.some((dove) => dove.accesa)).length)} aperta>
                <p className="tenue">
                  Le usano i progetti dell'ambiente in cui sono accese e, per l'ambiente del centro, la Home; ogni loro azione chiede il consenso come le
                  altre.
                </p>
                {estensioni.length === 0 ? (
                  <p className="tenue vuota">Ancora nessuna.</p>
                ) : (
                  <ul className="credenziali-vault">
                    {estensioni.map((estensione) => (
                      <VistaEstensione key={estensione.id} estensione={estensione} ambienti={elenco} />
                    ))}
                  </ul>
                )}
              </Sezione>
              <EstensioniDellInterfaccia />
              <ScambioDiEstensioni stato={stato} ambienti={elenco} />
              <Sezione id="ambienti" titolo="Già negli ambienti" riassunto={elenco.length === 1 ? "un ambiente" : `${elenco.length} ambienti`}>
                <p className="tenue">
                  Ciò che hai installato per conto tuo in un ambiente, fuori da Shinka. I progetti di quell'ambiente lo usano già; Shinka lo mostra e basta:
                  non lo copia, non lo spegne e non lo toglie.
                </p>
                <ul className="credenziali-vault">
                  {elenco.map((ambiente) => (
                    <GiaNellAmbiente key={ambiente.id} ambiente={ambiente} viste={stato.dellAmbiente[ambiente.id]} />
                  ))}
                </ul>
              </Sezione>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const CHIAVE_SEZIONI = "shinka.estensioni.sezioni";

function sezioniRicordate(): Record<string, boolean> {
  try {
    const lette: unknown = JSON.parse(localStorage.getItem(CHIAVE_SEZIONI) ?? "{}");
    return typeof lette === "object" && lette !== null ? (lette as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function quanteAccese(quante: number, accese: number): string {
  if (quante === 0) return "nessuna";
  return `${quante} · ${accese === 0 ? "nessuna accesa" : accese === 1 ? "una accesa" : `${accese} accese`}`;
}

/**
 * Una sezione della pagina che si apre e si chiude: da chiusa mostra il titolo e un riassunto, così
 * la pagina si legge a colpo d'occhio. Il browser ricorda come il proprietario l'ha lasciata.
 */
function Sezione({ id, titolo, riassunto, aperta = false, children }: { id: string; titolo: string; riassunto?: string; aperta?: boolean; children: ReactNode }): ReactNode {
  const [eAperta, setAperta] = useState(() => sezioniRicordate()[id] ?? aperta);
  return (
    <section className="sezione-pagina" aria-labelledby={`titolo-${id}`}>
      <details
        open={eAperta}
        onToggle={(evento) => {
          const ora = evento.currentTarget.open;
          if (ora === eAperta) return;
          setAperta(ora);
          try {
            localStorage.setItem(CHIAVE_SEZIONI, JSON.stringify({ ...sezioniRicordate(), [id]: ora }));
          } catch {
            // Senza memoria del browser la sezione torna com'era alla prossima visita.
          }
        }}
      >
        <summary>
          <h2 className="titolo-sezione" id={`titolo-${id}`}>
            {titolo}
          </h2>
          {riassunto !== undefined && <span className="riassunto-sezione">{riassunto}</span>}
        </summary>
        <div className="corpo-sezione">{children}</div>
      </details>
    </section>
  );
}

export function VistaEstensione({ estensione, ambienti }: { estensione: Estensione; ambienti: Ambiente[] }): ReactNode {
  const [daConfermare, setDaConfermare] = useState(false);
  const [errore, setErrore] = useState<string>();

  async function rimuovi(): Promise<void> {
    setErrore(undefined);
    try {
      await rimuoviEstensione(estensione.id);
    } catch (causa) {
      setDaConfermare(false);
      setErrore(inParole(causa, "Estensione non rimossa."));
    }
  }

  // Gli ambienti che ci sono, e quelli in cui era stata accesa e che non ci sono più.
  const locale = estensione.definizione.tipo === "modello-locale";
  const accese = ambienti.filter((uno) => estensione.ambienti.some((dove) => dove.idAmbiente === uno.id && dove.accesa)).map((uno) => uno.nome);
  const spariti = estensione.ambienti.filter((dove) => !ambienti.some((uno) => uno.id === dove.idAmbiente));
  return (
    <li className="credenziale-vault">
      <details className="scheda-estensione">
        <summary>
          <span className="nome-credenziale">{estensione.nome}</span>
          <span className="tenue">{tipoInParole(estensione.definizione.tipo)}</span>
          <span className={accese.length > 0 ? "stato-estensione accesa" : "stato-estensione"}>
            {accese.length === 0 ? (locale ? "spento" : "spenta") : `${locale ? "acceso" : "accesa"} in ${accese.length === 1 ? accese[0] : `${accese.length} ambienti`}`}
          </span>
        </summary>
        <div className="estensione corpo-scheda-estensione">
      <p>{estensione.descrizione}</p>
      <Definizione estensione={estensione} />
      <VariantiInChiaro varianti={estensione.varianti} />
      <TabellaMotori estensione={estensione} ambienti={ambienti} />
      {estensione.definizione.tipo === "modello-locale" && <RispostaMassima id={estensione.id} uscita={estensione.definizione.uscita} contesto={estensione.definizione.contesto} />}
      {estensione.contenuto !== undefined && (
        <details className="dettaglio-installazione">
          <summary>Che cosa contiene</summary>
          <ul>
            {contenutoInRighe(estensione.contenuto).map((riga) => (
              <li key={riga}>{riga}</li>
            ))}
          </ul>
        </details>
      )}
      {estensione.chiavi.length > 0 && (
        <p className="dove-vale">
          <span className="tenue">chiavi dal vault</span>{" "}
          {estensione.chiavi.map((chiave) => (
            <code key={chiave}>{chiave}</code>
          ))}
        </p>
      )}
      <ul className="ambienti-estensione">
        {ambienti.map((ambiente) => (
          <InAmbiente key={ambiente.id} estensione={estensione} ambiente={ambiente} />
        ))}
        {spariti.map((dove) => (
          <li key={dove.idAmbiente} className="tenue">
            Era accesa in un ambiente che non c'è più.
          </li>
        ))}
      </ul>
      {daConfermare ? (
        <div className="pulsanti">
          <button type="button" onClick={() => void rimuovi()}>
            {locale ? "Conferma: toglilo dall'elenco" : "Conferma: toglila dall'elenco"}
          </button>
          <button type="button" className="discreto" onClick={() => setDaConfermare(false)}>
            Annulla
          </button>
        </div>
      ) : (
        <button type="button" className="discreto piccolo" onClick={() => setDaConfermare(true)}>
          Togli dall'elenco
        </button>
      )}
      {errore !== undefined && (
        <p className="errore" role="alert">
          {errore}
        </p>
      )}
        </div>
      </details>
    </li>
  );
}

/** Un'estensione in un ambiente: accesa o spenta, con il pulsante per cambiarlo. Accenderla la prova di nuovo. */
function InAmbiente({ estensione, ambiente }: { estensione: Estensione; ambiente: Ambiente }): ReactNode {
  const [inCorso, setInCorso] = useState(false);
  const [nota, setNota] = useState<string>();
  const dove = estensione.ambienti.find((uno) => uno.idAmbiente === ambiente.id);
  const accesa = dove?.accesa === true;
  const locale = estensione.definizione.tipo === "modello-locale";

  async function cambia(): Promise<void> {
    setInCorso(true);
    setNota(undefined);
    try {
      const esito = await accendiEstensione(estensione.id, ambiente.id, !accesa);
      if (esito.stato === "non-partita") setNota(`Non è partita, e resta spenta${esito.motivo === undefined ? "." : `: ${esito.motivo}`}`);
    } catch (causa) {
      setNota(inParole(causa, "Non è riuscito."));
    } finally {
      setInCorso(false);
    }
  }

  return (
    <li className={accesa ? "ambiente-estensione accesa" : "ambiente-estensione"}>
      <div className="riga-ambiente">
        <span className="nome">{ambiente.nome}</span>
        <span className="stato">{locale ? (accesa ? "acceso" : dove === undefined ? "mai acceso qui" : "spento") : accesa ? "accesa" : dove === undefined ? "mai accesa qui" : "spenta"}</span>
        <button type="button" className="discreto piccolo" disabled={inCorso || (!accesa && !ambiente.attivo)} onClick={() => void cambia()}>
          {inCorso ? (accesa ? "Spengo…" : "Provo…") : accesa ? "Spegni" : "Accendi"}
        </button>
      </div>
      {dove !== undefined && dove.strumenti.length > 0 && (
        <details className="strumenti-estensione">
          <summary>
            {quantiStrumenti(dove.strumenti)}
            {dove.token !== undefined && <span className="tenue"> · circa {dove.token.toLocaleString("it-IT")} token nel contesto, se caricati tutti</span>}
          </summary>
          <p>
            {dove.strumenti.map((strumento) => (
              <code key={strumento}>{strumento}</code>
            ))}
          </p>
        </details>
      )}
      {!accesa && !ambiente.attivo && <div className="tenue">L'ambiente è spento: si accende lì quando torna attivo.</div>}
      {accesa && !ambiente.delCentro && estensione.definizione.tipo === "modello-locale" && (
        <ModelloInRete estensione={estensione} ambiente={ambiente} indirizzo={dove?.inRete?.indirizzo} porta={estensione.definizione.porta} />
      )}
      {nota !== undefined && (
        <p className="errore" role="alert">
          {nota}
        </p>
      )}
    </li>
  );
}

/**
 * La risposta massima di un modello locale: Claude Code tiene da parte per la compattazione la
 * risposta massima più 13.000 token. Con un contesto piccolo, abbassarla lascia più spazio al lavoro.
 */
function RispostaMassima({ id, uscita, contesto }: { id: string; uscita: number; contesto: number }): ReactNode {
  const [scritta, setScritta] = useState(String(uscita));
  const [inCorso, setInCorso] = useState(false);
  const [errore, setErrore] = useState<string>();
  const numero = Number(scritta);
  const valida = Number.isInteger(numero) && numero >= 1024 && numero <= Math.floor(contesto / 2);
  return (
    <div className="risposta-massima">
      <label>
        <span className="tenue">Risposta massima, ragionamento compreso (token)</span>
        <input type="number" min={1024} max={Math.floor(contesto / 2)} step={1024} value={scritta} onChange={(evento) => setScritta(evento.target.value)} />
      </label>
      <button
        type="button"
        className="discreto piccolo"
        disabled={inCorso || !valida || numero === uscita}
        onClick={() => {
          setInCorso(true);
          setErrore(undefined);
          impostaUscita(id, numero)
            .catch((causa: unknown) => setErrore(inParole(causa, "Non è riuscito.")))
            .finally(() => setInCorso(false));
        }}
      >
        Salva
      </button>
      <p className="tenue">
        Riserva per la compattazione: {((valida ? numero : uscita) + 13_000).toLocaleString("it-IT")} token su {contesto.toLocaleString("it-IT")}, cioè la risposta massima più
        13.000. Vale dalle conversazioni che partono dopo.
      </p>
      {errore !== undefined && (
        <p className="errore" role="alert">
          {errore}
        </p>
      )}
    </div>
  );
}

/**
 * Un modello locale in rete (ADR 0053): lo usano anche la Home e i progetti delle altre macchine,
 * raggiungendolo all'indirizzo di questo ambiente con una chiave che Shinka tiene per sé.
 */
function ModelloInRete({ estensione, ambiente, indirizzo, porta }: { estensione: Estensione; ambiente: Ambiente; indirizzo: string | undefined; porta: number }): ReactNode {
  const [scritto, setScritto] = useState(indirizzo ?? ambiente.indirizzoDelNodo ?? "");
  const [inCorso, setInCorso] = useState(false);
  const [errore, setErrore] = useState<string>();
  const inRete = indirizzo !== undefined;
  // Su Windows il firewall va aperto una volta; se si conosce l'indirizzo del centro, solo per lui.
  const centro = /^https?:\/\/(\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?/.exec(ambiente.indirizzoDelCentro ?? "")?.[1];
  const regola =
    `New-NetFirewallRule -DisplayName "Shinka ${estensione.nome}" -Direction Inbound -Protocol TCP -LocalPort ${porta} -Action Allow` +
    (centro === undefined ? "" : ` -RemoteAddress ${centro}`);

  async function imposta(valore: string | null): Promise<void> {
    setInCorso(true);
    setErrore(undefined);
    try {
      await mettiInRete(estensione.id, ambiente.id, valore);
    } catch (causa) {
      setErrore(inParole(causa, "Non è riuscito."));
    } finally {
      setInCorso(false);
    }
  }

  return (
    <div className="modello-in-rete">
      <label className="scelta-in-rete">
        <input
          type="checkbox"
          checked={inRete}
          disabled={inCorso || (!inRete && scritto.trim() === "")}
          onChange={(evento) => void imposta(evento.target.checked ? scritto.trim() : null)}
        />
        In rete: lo usano anche la Home e i progetti delle altre macchine
      </label>
      <label className="indirizzo-in-rete">
        <span className="tenue">Indirizzo di «{ambiente.nome}» visto dal centro</span>
        <input value={scritto} disabled={inRete || inCorso} placeholder="192.168.1.20" onChange={(evento) => setScritto(evento.target.value)} />
      </label>
      {inRete && (
        <p className="tenue">
          Il server ascolta sulla porta {porta} anche dalla rete di casa e vuole una chiave, che Shinka tiene per sé: chi non la conosce non lo usa.
          {/windows/i.test(ambiente.sistema) && (
            <>
              {" "}Su Windows il firewall lo lascia passare dopo una regola, da creare una volta in un PowerShell da amministratore:
              <code className="comando-firewall">{regola}</code>
            </>
          )}
        </p>
      )}
      {errore !== undefined && (
        <p className="errore" role="alert">
          {errore}
        </p>
      )}
    </div>
  );
}

/**
 * Le estensioni dell'interfaccia (ADR 0054): temi, pagine e pulsanti scritti da Claude. Qui si
 * spengono, si riaccendono e si tolgono; per aggiungerne o cambiarne una si chiede alla Home.
 */
/**
 * Portare le estensioni in un'altra Shinka (ADR 0071): si scelgono e si scarica un file; nell'altra
 * lo si carica, e nella Home compare una scheda per ciascuna. Le chiavi non viaggiano.
 */
function ScambioDiEstensioni({ stato, ambienti }: { stato: StatoEstensioni; ambienti: Ambiente[] }): ReactNode {
  const quadro = useQuadroCorrente();
  const interfaccia = quadro.interfaccia?.estensioni ?? [];
  const [escluse, setEscluse] = useState<ReadonlySet<string>>(new Set());
  const [idAmbiente, setIdAmbiente] = useState("centro");
  const [inCorso, setInCorso] = useState(false);
  const [esito, setEsito] = useState<string>();
  const [errore, setErrore] = useState<string>();
  const attivi = ambienti.filter((ambiente) => ambiente.attivo);
  const voci = [...stato.estensioni.filter((una) => una.definizione.tipo !== "modello-locale").map((una) => ({ id: una.id, nome: una.nome, genere: "motori" as const })), ...interfaccia.map((una) => ({ id: una.id, nome: una.nome, genere: "interfaccia" as const }))];
  const scelte = voci.filter((voce) => !escluse.has(voce.id));

  async function esporta(): Promise<void> {
    setInCorso(true);
    setErrore(undefined);
    setEsito(undefined);
    try {
      const file = await esportaEstensioni({ motori: scelte.filter((v) => v.genere === "motori").map((v) => v.id), interfaccia: scelte.filter((v) => v.genere === "interfaccia").map((v) => v.id) });
      const collegamento = document.createElement("a");
      collegamento.href = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }));
      collegamento.download = nomeDelFileDiEstensioni(new Date());
      collegamento.click();
      URL.revokeObjectURL(collegamento.href);
      setEsito(`Scaricato il file con ${scelte.length === 1 ? "un'estensione" : `${scelte.length} estensioni`}: le chiavi del vault non ci sono, solo i loro nomi.`);
    } catch (causa) {
      setErrore(inParole(causa, "Il file non si è preparato."));
    } finally {
      setInCorso(false);
    }
  }

  async function importa(file: File): Promise<void> {
    setInCorso(true);
    setErrore(undefined);
    setEsito(undefined);
    try {
      let letto: unknown;
      try {
        letto = JSON.parse(await file.text());
      } catch {
        throw new Error("Il file non si legge: non è un file di estensioni di Shinka.");
      }
      const risposta = await importaEstensioni(letto, idAmbiente);
      setEsito(
        [
          risposta.proposte.length === 0 ? "" : `Nella Home ${risposta.proposte.length === 1 ? "c'è la scheda" : `ci sono ${risposta.proposte.length} schede`} da confermare: ${risposta.proposte.join(", ")}. Nulla entra senza il tuo sì.`,
          ...risposta.saltate.map((una) => `«${una.nome}» non è stata proposta: ${una.motivo}`),
        ]
          .filter((riga) => riga !== "")
          .join(" "),
      );
    } catch (causa) {
      setErrore(inParole(causa, "Il file non si è importato."));
    } finally {
      setInCorso(false);
    }
  }

  return (
    <Sezione id="scambio" titolo="Portale in un'altra Shinka" riassunto="esporta e importa un file">
      <div className="scambio-estensioni">
      <p className="tenue">
        Scarica un file con le estensioni che scegli, e caricalo nella pagina Estensioni dell'altra Shinka: lì ognuna arriva come scheda da confermare nella
        Home. Le chiavi del vault non viaggiano: il file dice solo quali servono.
      </p>
      {voci.length > 0 && (
        <>
          <ul className="elenco-scambio">
            {voci.map((voce) => (
              <li key={voce.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={!escluse.has(voce.id)}
                    onChange={(evento) => {
                      const prossime = new Set(escluse);
                      if (evento.target.checked) prossime.delete(voce.id);
                      else prossime.add(voce.id);
                      setEscluse(prossime);
                    }}
                  />{" "}
                  {voce.nome} <span className="tenue">· {voce.genere === "motori" ? "dei motori" : "dell'interfaccia"}</span>
                </label>
              </li>
            ))}
          </ul>
          <div className="pulsanti">
            <button type="button" disabled={inCorso || scelte.length === 0} onClick={() => void esporta()}>
              Scarica il file
            </button>
          </div>
        </>
      )}
      <h3 className="titolo-sezione">Da un'altra Shinka</h3>
      <div className="pulsanti">
        <label>
          Le estensioni dei motori si provano in{" "}
          <select value={idAmbiente} onChange={(evento) => setIdAmbiente(evento.target.value)}>
            {attivi.map((ambiente) => (
              <option key={ambiente.id} value={ambiente.id}>
                {ambiente.nome}
              </option>
            ))}
          </select>
        </label>
        <label className="pulsante" style={{ position: "relative" }}>
          Importa un file
          <input
            type="file"
            accept=".json,application/json"
            className="nascosto-ma-raggiungibile"
            disabled={inCorso}
            onChange={(evento) => {
              const file = evento.target.files?.[0];
              evento.target.value = "";
              if (file !== undefined) void importa(file);
            }}
          />
        </label>
      </div>
      {esito !== undefined && (
        <p className="tenue" role="status">
          {esito}
        </p>
      )}
      {errore !== undefined && (
        <p className="errore" role="alert">
          {errore}
        </p>
      )}
      </div>
    </Sezione>
  );
}

function EstensioniDellInterfaccia(): ReactNode {
  const quadro = useQuadroCorrente();
  const [inCorso, setInCorso] = useState<string>();
  const [errore, setErrore] = useState<string>();
  const elenco = quadro.interfaccia?.estensioni ?? [];

  async function fai(id: string, azione: () => Promise<void>): Promise<void> {
    setInCorso(id);
    setErrore(undefined);
    try {
      await azione();
    } catch (causa) {
      setErrore(inParole(causa, "Non è riuscito."));
    } finally {
      setInCorso(undefined);
    }
  }

  return (
    <Sezione id="interfaccia" titolo="Dell'interfaccia" riassunto={quanteAccese(elenco.length, elenco.filter((una) => una.accesa).length)} aperta>
      <p className="tenue">
        Temi, pagine e pulsanti che cambiano l'aspetto di Shinka o le aggiungono funzioni. Li scrive la Home quando glieli chiedi, e
        entrano solo se confermi la sua scheda. Se un tema rompe l'interfaccia, aprila con «?senza-estensioni» nell'indirizzo.
      </p>
      {elenco.length === 0 ? (
        <p className="tenue vuota">Ancora nessuna.</p>
      ) : (
        <ul className="credenziali-vault">
          {elenco.map((una) => (
            <li key={una.id} className="credenziale-vault">
              <details className="scheda-estensione">
                <summary>
                  <span className="nome-credenziale">{una.nome}</span>
                  <span className={una.accesa ? "stato-estensione accesa" : "stato-estensione"}>{una.accesa ? "accesa" : "spenta"}</span>
                </summary>
                <div className="corpo-scheda-estensione">
              <div>{una.descrizione}</div>
              <div className="tenue">
                {[
                  una.tema === undefined ? "" : "un tema",
                  ...conICampiNuovi(una).pagine.map((pagina) => `la pagina «${pagina.titolo}»${pagina.posti.length === 0 ? "" : ` (${pagina.posti.map((voce) => voce.posto).join(", ")})`}`),
                  ...una.pulsanti.map((pulsante) => `il pulsante «${pulsante.etichetta}»`),
                  ...(una.comandi ?? []).map((comando) => `il comando «${comando.etichetta}»`),
                  (una.api ?? []).length === 0 ? "" : (una.api ?? []).includes("tutte") ? "tutte le API" : `API: ${(una.api ?? []).join(", ")}`,
                ]
                  .filter((parte) => parte !== "")
                  .join(", ")}
              </div>
                  <div className="pulsanti">
                    <button type="button" className="discreto piccolo" disabled={inCorso !== undefined} onClick={() => void fai(una.id, () => accendiInterfaccia(una.id, !una.accesa))}>
                      {una.accesa ? "Spegni" : "Accendi"}
                    </button>
                    <button type="button" className="discreto piccolo" disabled={inCorso !== undefined} onClick={() => void fai(una.id, () => togliInterfaccia(una.id))}>
                      Togli
                    </button>
                  </div>
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
      {errore !== undefined && (
        <p className="errore" role="alert">
          {errore}
        </p>
      )}
    </Sezione>
  );
}

/** Ciò che un ambiente aveva già, l'ultima volta che Shinka ha guardato. */
function GiaNellAmbiente({ ambiente, viste }: { ambiente: Ambiente; viste: EstensioniDellAmbiente | undefined }): ReactNode {
  const [inCorso, setInCorso] = useState(false);
  const [errore, setErrore] = useState<string>();

  async function guarda(): Promise<void> {
    setInCorso(true);
    setErrore(undefined);
    try {
      await guardaEstensioniDellAmbiente(ambiente.id);
    } catch (causa) {
      setErrore(inParole(causa, "Non sono riuscito a guardare."));
    } finally {
      setInCorso(false);
    }
  }

  const altre = viste === undefined ? 0 : viste.quanteSkill - viste.skill.length;
  return (
    <li className="credenziale-vault">
      <div className="riga-credenziale">
        <span className="nome-credenziale">{ambiente.nome}</span>
        <span className="tenue">{viste === undefined ? "mai guardato" : `visto il ${momentoInBreve(viste.quando)}`}</span>
      </div>
      {viste !== undefined && (
        <>
          <p className="dove-vale">
            <span className="tenue">server MCP</span>{" "}
            {viste.server.length === 0
              ? "nessuno"
              : viste.server.map((server) => (
                  <code key={server.nome} title={server.provenienza}>
                    {server.nome}
                  </code>
                ))}
          </p>
          <p className="dove-vale">
            <span className="tenue">plugin</span>{" "}
            {viste.plugin.length === 0
              ? "nessuno"
              : viste.plugin.map((plugin) => (
                  <code key={plugin.nome}>{plugin.versione === undefined ? plugin.nome : `${plugin.nome} ${plugin.versione}`}</code>
                ))}
          </p>
          {viste.quanteSkill > 0 && (
            <details className="strumenti-estensione">
              <summary>{viste.quanteSkill === 1 ? "Una skill o un comando" : `${viste.quanteSkill} tra skill e comandi`}</summary>
              <p>
                {viste.skill.map((skill) => (
                  <code key={skill}>{skill}</code>
                ))}
                {altre > 0 && <span className="tenue">… e altre {altre}</span>}
              </p>
            </details>
          )}
        </>
      )}
      <button type="button" className="discreto piccolo" disabled={inCorso || !ambiente.attivo} onClick={() => void guarda()}>
        {inCorso ? "Guardo…" : viste === undefined ? "Guarda adesso" : "Aggiorna"}
      </button>
      {!ambiente.attivo && <div className="tenue">L'ambiente è spento.</div>}
      {errore !== undefined && (
        <p className="errore" role="alert">
          {errore}
        </p>
      )}
    </li>
  );
}
