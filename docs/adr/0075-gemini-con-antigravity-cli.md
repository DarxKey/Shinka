---
status: accepted
---

# Gemini come terzo motore, con Antigravity CLI

Il 4 dicembre 2026 il proprietario ha chiesto Gemini come modello, con l'abbonamento come per Claude e Codex. Ha un abbonamento Google AI Pro.

## Che cosa si è saputo

- Gemini CLI non serve più l'abbonamento: chi ha Google AI Pro o Ultra usa **Antigravity CLI** (il programma `agy`, `antigravity` nel pacchetto), con l'accesso dell'account Google.
- Antigravity parla **ACP** (Agent Client Protocol, versione 1) con `agy acp`: JSON-RPC a righe su stdin e stdout. Provato con il programma vero: sessioni nuove, riprese in un processo nuovo, ricaricate con la storia; testo e ragionamento a frammenti; azioni con il loro genere (`execute`, `edit`, `read`…); permessi chiesti al client; modello, livello di ragionamento e modo come opzioni della sessione; server MCP da avviare come processi; istruzioni aggiunte a quelle di sistema (`_meta.antigravity.systemPrompt.append`); i token del turno.
- L'accesso: `agy acp --login` stampa l'indirizzo di Google, il proprietario entra e incolla il codice che la pagina gli mostra. Dove non c'è un portachiavi di sistema, come nel container del centro, Antigravity tiene l'accesso in un file della cartella dell'utente.
- Le regole di Google: i termini di Antigravity permettono di guidarlo da un'interfaccia di terzi via ACP e di usarlo senza terminale; un responsabile del progetto ha scritto che con l'abbonamento non è permesso usarlo come «lavoratore» dentro un altro agente. Chi viola le regole rischia la sospensione dell'accesso.

## Decisioni

- **Un motore fatto per Gemini**, scelto dal proprietario al posto di un motore ACP generico: `src/nodo/gemini/`, accanto a `codex/`. Il resto di Shinka lo tratta come gli altri due: si sceglie per conversazione, nel menu del modello e nelle Impostazioni; il passaggio da un motore all'altro porta gli ultimi scambi.
- **Ovunque, a rischio del proprietario.** Gemini si può usare in ogni parte di Shinka, anche come chi implementa e nei lavori programmati: il proprietario ha scelto così sapendo delle regole di Google. La pagina degli accessi lo ricorda.
- **Il programma lo scarica Shinka** (`programma.ts`), al primo accesso in un ambiente: dal manifesto da cui lo prende lo script d'installazione di Google, con l'impronta SHA-512 controllata prima di usarlo, in `~/.shinka/antigravity`. Gli aggiornamenti da soli del programma sono spenti; `SHINKA_ANTIGRAVITY` indica un programma già installato.
- **L'accesso** si fa come quello di Claude, dalla pagina Impostazioni: Shinka mostra l'indirizzo di Google, il proprietario incolla il codice, Shinka lo scrive al programma. Gemini ha l'accesso se Antigravity lascia elencare le sue sessioni.
- **La conversazione** (`conversazione-gemini.ts`) tiene il programma acceso tra un messaggio e l'altro e lo spegne dopo quindici minuti fermo; la sessione si riprende con `session/resume`.
  - Modello, livello di ragionamento e modo si danno alla sessione prima di ogni messaggio, solo se cambiati. L'impegno «max» diventa il livello più alto di Gemini.
  - I modi dei permessi: «chiedi» è il modo predefinito di Antigravity, «modifiche libere» è «accept-edits», «automatico» e «senza permessi» sono «auto»; senza permessi Shinka risponde sì da sé a ogni richiesta.
  - Gli strumenti di Shinka arrivano attraverso un ponte (`ponte-strumenti.ts`): un processo che Antigravity avvia e che si collega alla conversazione su 127.0.0.1, con un gettone. Le estensioni che sono programmi passano com'è; quelle remote, per ora, no.
  - I comandi in sfondo sono quelli di Shinka (ADR 0073): Antigravity non avvisa quando finisce un comando lanciato in sfondo.

## Conseguenze

- Nel modo «chiedi» Antigravity scrive i file della cartella senza chiedere: le sue regole sui permessi valgono prima di quelle di Shinka. I comandi e gli strumenti chiedono.
- Mancano, per ora: ripartire da un messaggio, i rami, la domanda a parte, il pannello delle modifiche, le immagini dei risultati e le estensioni remote.
- Il primo accesso in un ambiente scarica quasi 300 MB.
- Un nodo di una versione precedente non conosce Gemini: nei suoi progetti il motore non c'è finché non si aggiorna.
