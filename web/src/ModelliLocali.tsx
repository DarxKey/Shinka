import { useState, type ReactNode } from "react";
import { aggiungiModelloLocale } from "./api.ts";
import { VistaEstensione } from "./Estensioni.tsx";
import { useQuadroCorrente } from "./Quadro.tsx";

/**
 * I modelli locali, nelle Impostazioni accanto a Claude e a Codex (ADR 0072): i server che Shinka
 * accende in un ambiente quando una conversazione li sceglie. Qui il proprietario li vede, li accende
 * e li spegne ambiente per ambiente, li mette in rete, li toglie, e ne aggiunge di nuovi da sé.
 */
export function SezioneModelliLocali(): ReactNode {
  const quadro = useQuadroCorrente();
  const ambienti = quadro.ambienti?.ambienti ?? [];
  // In un'installazione senza estensioni i modelli locali non ci sono.
  if (quadro.estensioni === undefined) return null;
  const modelli = quadro.estensioni.estensioni.filter((una) => una.definizione.tipo === "modello-locale");
  return (
    <section aria-labelledby="titolo-modelli-locali">
      <h2 id="titolo-modelli-locali">Modelli locali</h2>
      <p className="tenue">
        Modelli che girano su una tua macchina, al posto di Claude o di Codex: li scegli dal menu del modello sotto la chat, o come chi implementa in un
        progetto. Shinka accende il server quando una conversazione lo sceglie e lo spegne dopo dieci minuti fermo. Con un modello locale non c'è la ricerca
        sul web.
      </p>
      {modelli.length === 0 ? (
        <p className="tenue vuota">Ancora nessuno.</p>
      ) : (
        <ul className="credenziali-vault">
          {modelli.map((modello) => (
            <VistaEstensione key={modello.id} estensione={modello} ambienti={ambienti} />
          ))}
        </ul>
      )}
      <ModelloNuovo />
    </section>
  );
}

/** Gli argomenti come li scrive il proprietario: uno per riga. */
function argomentiDa(testo: string): string[] {
  return testo
    .split(/\r?\n/)
    .map((riga) => riga.trim())
    .filter((riga) => riga !== "");
}

function ModelloNuovo(): ReactNode {
  const quadro = useQuadroCorrente();
  const attivi = (quadro.ambienti?.ambienti ?? []).filter((uno) => uno.attivo);
  const [nome, setNome] = useState("");
  const [scelto, setScelto] = useState("");
  const [comando, setComando] = useState("");
  const [argomenti, setArgomenti] = useState("");
  const [porta, setPorta] = useState("");
  const [modello, setModello] = useState("");
  const [contesto, setContesto] = useState("");
  const [lavoro, setLavoro] = useState(false);
  const [esito, setEsito] = useState<{ errore?: string; fatto?: string }>({});
  const idAmbiente = attivi.some((uno) => uno.id === scelto) ? scelto : (attivi[0]?.id ?? "");
  const completo = nome.trim() !== "" && idAmbiente !== "" && comando.trim() !== "" && Number(porta) >= 1024 && modello.trim() !== "" && Number(contesto) >= 1024;

  async function aggiungi(): Promise<void> {
    setLavoro(true);
    setEsito({});
    try {
      const risposta = await aggiungiModelloLocale({
        nome: nome.trim(),
        idAmbiente,
        comando: comando.trim(),
        argomenti: argomentiDa(argomenti),
        porta: Number(porta),
        modello: modello.trim(),
        contesto: Number(contesto),
      });
      if (risposta.stato === "non-partita") {
        setEsito({ errore: `Il server non è partito, e il modello non è stato aggiunto${risposta.motivo === undefined ? "." : `: ${risposta.motivo}`}` });
        return;
      }
      setEsito({ fatto: `«${nome.trim()}» è partito ed è nell'elenco.` });
      setNome("");
      setComando("");
      setArgomenti("");
      setPorta("");
      setModello("");
      setContesto("");
    } catch (causa) {
      setEsito({ errore: causa instanceof Error ? causa.message : "Il modello non è stato aggiunto." });
    } finally {
      setLavoro(false);
    }
  }

  return (
    <details className="modello-nuovo">
      <summary>Aggiungi un modello locale</summary>
      <p className="tenue">
        Serve un server che parla come l'API di Anthropic, per esempio llama-server. Puoi anche chiederlo alla Home, che ti prepara la scheda. Quando
        aggiungi, l'ambiente avvia il server una volta per provarlo: può volerci qualche minuto, il tempo di caricare il modello.
      </p>
      <form
        className="modulo-impostazioni"
        onSubmit={(evento) => {
          evento.preventDefault();
          if (completo && !lavoro) void aggiungi();
        }}
      >
        <label>
          Nome in Shinka
          <input type="text" value={nome} onChange={(evento) => setNome(evento.target.value)} placeholder="qwen" required />
        </label>
        <label>
          Ambiente in cui gira
          <select value={idAmbiente} onChange={(evento) => setScelto(evento.target.value)}>
            {attivi.map((ambiente) => (
              <option key={ambiente.id} value={ambiente.id}>
                {ambiente.nome}
              </option>
            ))}
          </select>
        </label>
        <label>
          Programma del server, con il percorso completo
          <input type="text" value={comando} onChange={(evento) => setComando(evento.target.value)} placeholder="C:\llama\llama-server.exe" required />
        </label>
        <label>
          Argomenti, uno per riga
          <textarea rows={5} value={argomenti} onChange={(evento) => setArgomenti(evento.target.value)} placeholder={"-m\nC:\\modelli\\modello.gguf\n--port\n8080\n--alias\nqwen"} />
        </label>
        <label>
          Porta su cui ascolta
          <input type="number" min={1024} max={65535} value={porta} onChange={(evento) => setPorta(evento.target.value)} placeholder="8080" required />
        </label>
        <label>
          Nome del modello per il server (per llama-server, il suo --alias)
          <input type="text" value={modello} onChange={(evento) => setModello(evento.target.value)} required />
        </label>
        <label>
          Contesto del server, in token (per llama-server, -c)
          <input type="number" min={1024} step={1024} value={contesto} onChange={(evento) => setContesto(evento.target.value)} placeholder="65536" required />
        </label>
        <div className="pulsanti">
          <button type="submit" disabled={lavoro || !completo}>
            {lavoro ? "Lo provo…" : "Prova e aggiungi"}
          </button>
        </div>
        {attivi.length === 0 && <p className="tenue">Nessun ambiente è attivo: un modello si prova lì prima di aggiungerlo.</p>}
        {esito.fatto !== undefined && (
          <p className="tenue" role="status">
            {esito.fatto}
          </p>
        )}
        {esito.errore !== undefined && (
          <p className="errore" role="alert">
            {esito.errore}
          </p>
        )}
      </form>
    </details>
  );
}
