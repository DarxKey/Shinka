import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ChatInVista } from "../../src/protocollo/attivita-chat.ts";
import { leggiAttivitaChat } from "./api.ts";
import { chiaveChat, MASSIMO_RIQUADRI, selezioneIniziale, type Scena } from "./scene.ts";
import { vaiA } from "./vista.ts";

interface Proprieta {
  scena: Scena;
  cambia: (nuova: Scena) => void;
  corrente?: { progetto: string | undefined; numero: number };
}

export function IconaRiquadri(): ReactNode {
  return <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
    {[2, 12].flatMap((x) => [2, 12].map((y) => <rect key={x + "-" + y} x={x} y={y} width="6" height="6" rx="1.5" />))}
  </svg>;
}

/** La chat e la griglia aprono la stessa scelta. Annullare lascia la scena intatta. */
export function Affianca(proprieta: Proprieta): ReactNode {
  const [aperto, apri] = useState(false);
  const etichetta = proprieta.corrente ? "Affianca un'altra conversazione in Riquadri" : "Scegli chat";
  return <>
    <button type="button" className={proprieta.corrente ? "menu-affianca discreto icona" : "mini scegli-chat"}
      aria-label={etichetta} title={etichetta} aria-haspopup="dialog" onClick={() => apri(true)}>
      <IconaRiquadri />{!proprieta.corrente && "Scegli chat"}
    </button>
    {aperto && <Scelta {...proprieta} chiudi={() => apri(false)} />}
  </>;
}

function Scelta({ scena, cambia, corrente, chiudi }: Proprieta & { chiudi: () => void }): ReactNode {
  const dialogo = useRef<HTMLDialogElement>(null);
  const [elenco, aggiorna] = useState<ChatInVista[]>();
  const [scelte, scegli] = useState<string[]>([]);
  const [filtro, filtra] = useState("");
  const [errore, segnala] = useState(false);
  // Fotografia all'apertura: un aggiornamento della bacheca non deve azzerare la scelta.
  const iniziale = useRef({ scena, corrente });
  useEffect(() => {
    const finestra = dialogo.current!;
    finestra.showModal();
    let attivo = true;
    void leggiAttivitaChat().then((chat) => {
      if (!attivo) return;
      aggiorna(chat);
      scegli(selezioneIniziale(iniziale.current.scena, chat, iniziale.current.corrente));
    }, () => { if (attivo) segnala(true); });
    return () => { attivo = false; finestra.close(); };
  }, []);
  const visibili = elenco?.filter((v) => [v.nome, v.titolo, v.nodo].join(" ").toLowerCase().includes(filtro.trim().toLowerCase()));
  const conferma = () => {
    if (scelte.join("\n") !== scena.chat.join("\n")) cambia({ ...scena, nome: "", chat: scelte });
    chiudi();
    vaiA({ tipo: "riquadri" });
  };
  return <dialog className="scelta-riquadri" ref={dialogo} aria-label="Scegli i riquadri" onCancel={chiudi}
    onClick={(e) => { if (e.target === e.currentTarget) chiudi(); }}>
    <div>
      <header><IconaRiquadri /><h2>Riquadri</h2><span aria-live="polite">{scelte.length} di {MASSIMO_RIQUADRI}</span></header>
      <input autoFocus type="search" aria-label="Filtra chat" placeholder="Cerca progetto, chat o nodo" value={filtro} onChange={(e) => filtra(e.target.value)} />
      <div className="opzioni-riquadri">
        {errore ? <p role="alert">Non riesco a leggere le chat. Chiudi e riprova.</p> : !visibili ? <p>Carico le chat…</p> :
          !visibili.length && <p>Nessuna chat trovata</p>}
        {visibili?.map((voce) => {
          const id = chiaveChat(voce);
          const posto = scelte.indexOf(id);
          return <button key={id} type="button" aria-pressed={posto >= 0}
            disabled={posto < 0 && scelte.length >= MASSIMO_RIQUADRI}
            onClick={() => scegli(posto < 0 ? [...scelte, id] : scelte.filter((s) => s !== id))}>
            <span aria-hidden="true">{posto < 0 ? "+" : posto + 1}</span>
            <strong>{voce.nome}</strong><small>{voce.nodo}</small>
            <span>{voce.titolo}</span>
          </button>;
        })}
      </div>
      <footer>
        <button type="button" className="discreto" onClick={chiudi}>Annulla</button>
        <button type="button" disabled={!scelte.length} onClick={conferma}>Apri riquadri</button>
      </footer>
    </div>
  </dialog>;
}
