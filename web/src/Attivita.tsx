import { useEffect, useState, type ReactNode } from "react";
import type { ChatInVista } from "../../src/protocollo/attivita-chat.ts";
import { conversazioneDellaChat } from "../../src/protocollo/chat-parallele.ts";
import { NOMI_MOTORI } from "../../src/protocollo/impostazioni.ts";
import { baseDellaChatDellaHome, baseDelProgetto, leggiAttivitaChat } from "./api.ts";
import { Affianca } from "./Affianca.tsx";
import { Chat } from "./Chat.tsx";
import { vaiA } from "./vista.ts";
import { chiaveChat, coppiaPrecedente, fase, leggiScene, MASSIMO_RIQUADRI, SFONDI, type Scena, type Sfondo } from "./scene.ts";

const FASI = { attesa: "Aspettano te", lavoro: "In corso", verifica: "Da rivedere", fermo: "A riposo" };
const ORDINE = Object.keys(FASI) as (keyof typeof FASI)[];

function leggi(chiave: string) {
  try { return localStorage.getItem("shinka." + chiave); } catch { return null; }
}

function salva(chiave: string, valore: string) {
  try { localStorage.setItem("shinka." + chiave, valore); } catch { /* Vale per la pagina aperta. */ }
}

export function useScena(principale: string) {
  const [scena, modifica] = useState<Scena>(() => leggiScene(leggi("scena"))[0] ?? { nome: "", sfondo: "lago", chat: coppiaPrecedente(leggi("affiancata"), principale) });
  return { scena, cambia: (nuova: Scena) => { modifica(nuova); salva("scena", JSON.stringify([nuova])); } };
}

export function Sfondi({ valore, cambia }: { valore: Sfondo; cambia: (sfondo: Sfondo) => void }): ReactNode {
  return <div className="sfondi" role="group" aria-label="Sfondo">
    {(Object.keys(SFONDI) as Sfondo[]).map((id) =>
      <button key={id} type="button" aria-pressed={valore === id} onClick={() => cambia(id)}>
        <span data-paesaggio={id} />{SFONDI[id]}
      </button>)}
  </div>;
}

function useRiepiloghi() {
  const [chat, aggiorna] = useState<ChatInVista[]>();
  const [errore, segnala] = useState(false);
  useEffect(() => {
    let attivo = true;
    let inCorso = false;
    let timer: number | undefined;
    async function leggiOra() {
      window.clearTimeout(timer);
      if (document.hidden || inCorso) return;
      inCorso = true;
      try {
        const nuove = await leggiAttivitaChat();
        if (attivo) { aggiorna(nuove); segnala(false); }
      } catch {
        if (attivo) segnala(true);
      } finally {
        inCorso = false;
        if (attivo && !document.hidden) timer = window.setTimeout(leggiOra, 4000);
      }
    }
    void leggiOra();
    document.addEventListener("visibilitychange", leggiOra);
    return () => { attivo = false; window.clearTimeout(timer); document.removeEventListener("visibilitychange", leggiOra); };
  }, []);
  return { chat, errore };
}

function nomeModello(voce: ChatInVista) {
  return [voce.motore && NOMI_MOTORI[voce.motore], voce.modello ?? "Predefinito"].filter(Boolean).join(" · ");
}

export function Attivita({ menu, griglia, scena, cambia, apri, allUscita }: ReturnType<typeof useScena> & {
  menu: ReactNode;
  griglia: boolean;
  apri: (voce: ChatInVista) => void;
  allUscita: () => void;
}): ReactNode {
  const { chat, errore } = useRiepiloghi();
  const [scene, impostaScene] = useState(() => leggiScene(leggi("scene")));
  const [filtro, filtra] = useState("");
  const [viste, segna] = useState<Record<string, string>>({});
  const [nome, rinomina] = useState("");
  const giaUsato = scene.some((s) => s.nome === nome.trim());
  const elenco = chat ?? [];
  const aperte = scena.chat.flatMap((id) => elenco.filter((v) => chiaveChat(v) === id));
  const selezionate = aperte.map(chiaveChat);
  const metti = (chat: string[]) => cambia({ ...scena, nome: "", chat });
  const togli = (id: string) => metti(selezionate.filter((c) => c !== id));
  const sfondo = (sfondo: Sfondo) => cambia({ ...scena, sfondo, nome: "" });
  const salvaScene = (nuove: Scena[]) => {
    impostaScene(nuove);
    salva("scene", JSON.stringify(nuove));
  };
  const collocate = elenco.map((voce) => {
    const id = chiaveChat(voce);
    return { voce, id, colonna: fase(voce, viste[id] ?? leggi("vista." + id) ?? undefined) };
  }).filter(({ voce }) => [voce.nome, voce.titolo, voce.nodo, nomeModello(voce), voce.incarico, ...voce.programmati ?? []]
    .join(" ").toLowerCase().includes(filtro.trim().toLowerCase()));
  const attesa = collocate.filter((c) => c.colonna === "attesa").length;
  return <section className="spazio-lavoro">
    <header className="testata">
      {menu}
      <div className="titoli"><h1>{griglia ? scena.nome || "Riquadri" : "Attività"}</h1></div>
      {!griglia && <input type="search" value={filtro} placeholder="Filtra attività" title="Cerca per chat, progetto, nodo o modello" aria-label="Filtra attività" onChange={(e) => filtra(e.target.value)} />}
      {griglia ? (aperte.length > 0 && <Affianca scena={scena} cambia={cambia} />) :
        <button className="mini" onClick={() => vaiA({ tipo: "riquadri" })}>Riquadri · {aperte.length}</button>}
    </header>
    {errore && <p role="alert">Aggiornamento interrotto. Riprovo tra poco.</p>}
    {!chat && !errore && <p role="status">Carico le chat…</p>}
    {chat && !griglia && <div className="tavola">
      <div className="strumenti-scena">
        <div><strong>{attesa ? "Hai " + attesa + (attesa === 1 ? " richiesta" : " richieste") : "Tutte le conversazioni"}</strong>
          <div className="tenue">{aperte.length} di {MASSIMO_RIQUADRI} riquadri · Aggiungi con +</div>
        </div>
        <Sfondi valore={scena.sfondo} cambia={sfondo} />
      </div>
      <div className="bacheca">
        {!collocate.length && filtro.trim() && <p className="nessun-risultato">Nessuna attività trovata</p>}
        {ORDINE.map((colonna) => {
          const lista = collocate.filter((v) => v.colonna === colonna)
            .sort((a, b) => (b.voce.fine?.quando ?? b.voce.ultima ?? "").localeCompare(a.voce.fine?.quando ?? a.voce.ultima ?? ""));
          return <section key={colonna} data-fase={colonna}>
            <h2>{FASI[colonna]} <span>{lista.length}</span></h2>
            {!lista.length && <div className="nessuna-chat">Nessuna chat</div>}
            {lista.map(({ voce, id }) => {
              const dentro = selezionate.includes(id);
              const quando = colonna === "lavoro" ? voce.ultima : voce.fine?.quando ?? voce.ultima;
              return <article className="carta-chat" key={id}>
                <button className="apri-chat" onClick={() => apri(voce)} title={[voce.nome, voce.titolo, voce.nodo, nomeModello(voce)].join(" · ")}>
                  <strong>{voce.nome}</strong>
                  <span className="argomento-chat">{voce.titolo}</span>
                  <small>{voce.nodo} · {nomeModello(voce)}</small>
                  {voce.passo && <span>Ora · {voce.passo}</span>}
                  {voce.incarico && <span>Incarico · {voce.incarico}</span>}
                  {!!voce.inSfondo && <span>In sfondo · {voce.inSfondo}</span>}
                  {voce.programmati?.map((titolo, i) => <span key={i}>Programmato · {titolo}</span>)}
                  {voce.fine && voce.condizione === "fermo" && voce.fine.durataMs > 0 &&
                    <span>Ultimo turno · {Math.max(1, Math.round(voce.fine.durataMs / 1000))} s</span>}
                  {voce.condizione === "ambiente-spento" && <em>Nodo offline</em>}
                  {voce.fine && voce.condizione === "fermo" && !voce.fine.riuscito && <em>Turno interrotto o non riuscito</em>}
                </button>
                <footer>
                  {quando && <time dateTime={quando} title={new Date(quando).toLocaleString("it")}>{new Date(quando).toLocaleString("it", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</time>}
                  {colonna === "verifica" && voce.fine && <button className="mini discreto" onClick={() => {
                    const data = voce.fine!.quando;
                    salva("vista." + id, data);
                    segna({ ...viste, [id]: data });
                  }}>Visto</button>}
                  <button className="mini" aria-label={(dentro ? "Togli dai riquadri " : "Aggiungi ai riquadri ") + voce.titolo}
                    aria-pressed={dentro} disabled={!dentro && aperte.length >= MASSIMO_RIQUADRI}
                    onClick={() => dentro ? togli(id) : metti([...selezionate, id])}>{dentro ? "✓" : "+"}</button>
                </footer>
              </article>;
            })}
          </section>;
        })}
      </div>
    </div>}
    {chat && griglia && <div className="barra-scene">
      <select aria-label="Apri scena" value={scena.nome} onChange={(e) => {
        const scelta = scene.find((s) => s.nome === e.target.value);
        if (scelta) cambia(scelta);
      }}>
        <option value="" disabled>Scene salvate</option>
        {scene.map((s) => <option key={s.nome}>{s.nome}</option>)}
      </select>
      <select aria-label="Sfondo della scena" value={scena.sfondo} onChange={(e) => sfondo(e.target.value as Sfondo)}>
        {Object.entries(SFONDI).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
      <form onSubmit={(e) => {
        e.preventDefault();
        if (!nome.trim() || !aperte.length || giaUsato) return;
        const nuova = { ...scena, nome: nome.trim(), chat: selezionate };
        salvaScene([...scene, nuova]); cambia(nuova); rinomina("");
      }}>
        <input aria-label="Nome della scena" placeholder="Nome della scena" maxLength={36} value={nome} onChange={(e) => rinomina(e.target.value)} />
        <button className="mini" disabled={!nome.trim() || !aperte.length || giaUsato}>Salva scena</button>
        {giaUsato && <span role="status">Nome già usato</span>}
      </form>
      {scena.nome && <button className="mini discreto" onClick={() => {
        if (window.confirm("Eliminare la scena «" + scena.nome + "»? Le chat restano aperte.")) {
          salvaScene(scene.filter((s) => s.nome !== scena.nome));
          metti(selezionate);
        }
      }}>Elimina scena</button>}
      {aperte.length < scena.chat.length && <span>Alcune chat non sono più aperte.</span>}
    </div>}
    {chat && griglia && aperte.length === 0 && <div className="riquadri-vuoti">
      <div className="anteprima-griglia" aria-hidden="true"><i /><i /><i /><i /></div>
      <h2>Affianca le tue conversazioni</h2>
      <p>Scegli fino a quattro chat della Home o dei progetti. Puoi salvare la disposizione come scena.</p>
      <Affianca scena={scena} cambia={cambia} />
    </div>}
    {griglia && aperte.length > 0 && <div className="riquadri" data-quanti={aperte.length}>
      {aperte.map((voce) => {
        const id = chiaveChat(voce);
        const base = voce.idProgetto ? baseDelProgetto(conversazioneDellaChat(voce.idProgetto, voce.numero)) : baseDellaChatDellaHome(voce.numero);
        return <Chat key={id} base={base} menu={null} titolo={voce.nome} sottotitolo={voce.titolo + " · " + voce.nodo}
          segnaposto={"Scrivi a " + voce.titolo + "…"} seVuota="Scrivi un messaggio per iniziare." allUscita={allUscita}
          {...(voce.condizione === "ambiente-spento" ? { bloccata: "Nodo offline" } : {})}
          strumenti={<>
            <button className="discreto mini" aria-label={"Apri " + voce.titolo} onClick={() => apri(voce)}>↗</button>
            <button className="discreto mini" aria-label={"Togli dai riquadri " + voce.titolo} onClick={() => togli(id)}>×</button>
          </>} />;
      })}
    </div>}
  </section>;
}
