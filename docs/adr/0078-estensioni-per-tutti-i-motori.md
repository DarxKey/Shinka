---
status: accepted
---

# Le estensioni per tutti i motori

Il 14 dicembre 2026 il proprietario ha fissato una regola: ogni estensione aggiunta a Shinka va resa disponibile a tutti i motori (Claude Code, Codex, Gemini e i modelli locali che passano da Claude Code), e ciò che un motore non può usare va detto, mai lasciato mancare in silenzio. Era successo con Context Mode: proposta dalla Home mentre parlava con Codex, era entrata con il solo profilo di Codex (`server --agent codex`); per Claude ne era servita una seconda voce, il plugin con hook e skill, e in Claude comparivano due copie degli stessi strumenti.

## Decisioni

- **Una voce, con varianti per motore.** Un'estensione ha una definizione comune e, se serve, una variante per motore (`varianti`): per esempio il plugin con gli hook per Claude, il server con `--agent codex` per Codex. Un motore con una variante riceve quella al posto della comune. La prova all'accensione avvia la comune e ogni variante, e l'estensione si accende solo se partono tutte. Le varianti viaggiano ai nodi e nel file di scambio.
- **Che cosa arriva a ciascun motore** (`disponibilitaPerMotore`): un server, locale o remoto, a tutti. Un plugin a Claude intero; a Codex e Gemini le sue skill e i server che dichiara, dati da Shinka (`serverDelPlugin`, con `${CLAUDE_PLUGIN_ROOT}` sostituito); hook, comandi e agenti solo a Claude, e la pagina e la scheda lo dicono. I modelli locali ricevono ciò che riceve Claude. Codex riceve le skill dei plugin tra le sue cartelle di skill; Gemini nella copia `.agents/skills` (ADR 0077).
- **Niente doppioni.** In Claude un'estensione server con lo stesso nome di un server che un plugin acceso già avvia non si dà; negli altri motori, tra un server di un plugin e un'estensione con lo stesso nome vale l'estensione.
- **Unire le voci.** `proponi_estensione` ha `varianti` e `sostituisce`: confermata la scheda, le estensioni indicate si tolgono dall'elenco. Così si unisce il caso di Context Mode, e ogni caso simile, con una scheda.
- **La pagina e la scheda** hanno una tabella: una riga per ambiente, una colonna per Claude, Codex, Gemini e modelli locali, con sì, in parte o no, e sotto che cosa arriva e che cosa manca.
- **La Home** propone sempre per tutti i motori: cerca nella documentazione dell'autore la forma per ciascuno, e non sceglie il profilo del motore con cui sta parlando.

## Context Mode e il suo hook

L'hook del plugin per Claude (`PostToolUse`, con la regola `mcp__.*`) sostituisce con un riassunto ogni uscita oltre 4096 byte, anche quella degli strumenti di Shinka, e rimanda a `ctx_search`. È una scelta dell'autore (la sua ADR-0027): la soglia non si cambia, e la variabile che la spostava è in via di togliersi. Shinka non modifica il codice di un plugin di terzi: per Claude si sceglie tra il plugin con l'hook e il solo server con il profilo `--agent claude-code`, che ha gli stessi strumenti senza l'hook.

## Conseguenze

- Un'estensione con varianti si prova più volte all'accensione.
- Un nodo di una versione precedente ignora le varianti: i suoi motori ricevono la definizione comune finché non si aggiorna.
