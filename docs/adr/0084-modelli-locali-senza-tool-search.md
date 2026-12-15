---
status: accepted
---

# I modelli locali senza Tool Search

Il 15 dicembre 2026 il proprietario ha segnalato che Inkling 2 Mini a 128K sul PC Windows, servito da llama.cpp b13265 con l'API di Anthropic, rispondeva HTTP 500: «Jinja Exception: Unsupported content part type: tool_reference». Claude Code, con Tool Search acceso, differisce gli strumenti MCP e li carica con un risultato che contiene blocchi `tool_reference`, che il template del modello non conosce. Claude Code ritenta senza Tool Search solo dopo un 400 o un 422, non dopo un 500.

## Che cosa si è saputo

- Con `ENABLE_TOOL_SEARCH=false` Claude Code manda ogni strumento MCP con il suo schema intero, senza `defer_loading`, e non dà ToolSearch.
- Riprendendo con Tool Search spento una sessione nata con Tool Search acceso, Claude Code stesso sostituisce i `tool_reference` della cronologia con il testo «[Tool references removed - tool search not enabled]»: al server non arrivano. Non serve nessun recupero, e la cronologia che il proprietario vede resta com'è.
- Provato dal vivo sul PC Windows con Inkling sulla porta 18249: acceso, HTTP 500 con l'errore del proprietario; spento, lo strumento MCP chiamato e il valore riferito; e la sessione fallita ripresa con Tool Search spento è andata a buon fine.

## Decisioni

- `ambientePerModelloLocale` mette `ENABLE_TOOL_SEARCH=false`, anche se l'ambiente lo chiede acceso: vale per ogni conversazione con un modello locale, di questo ambiente o in rete, nella Home, nei progetti e per chi implementa, che passano tutte di lì.
- Si riaccende solo per un modello la cui definizione lo dice (`ricercaStrumenti: true`), quando è accertato che il server lo regge. `proponi_estensione` ha il campo, spento di suo.
- Le conversazioni con Claude in cloud restano come sono.

## Conseguenze

- Con un modello locale tutti gli strumenti MCP stanno nel contesto dall'inizio: pesano di più, e per questo con un modello locale valgono solo gli strumenti di Shinka e delle estensioni (`strictMcpConfig`).
- I parametri dei modelli già registrati, Inkling 128K compreso, non cambiano.
