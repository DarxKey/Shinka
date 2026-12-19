---
status: accepted
---

# I sondaggi asincroni di Codex aspettano il proprietario anche dopo la fine del turno

Codex 0.177.3 ha due strumenti per le domande: `request_user_input`, che ferma il turno finché il proprietario risponde, e `request_user_input_async`, che risponde subito «accepted» e lascia andare avanti il modello. Con l'ADR 0078 la scheda delle domande asincrone era legata al turno: quando Codex chiudeva il turno, cosa che fa spesso subito dopo averle poste, la scheda si annullava e la scelta del proprietario non arrivava più a nessuno. Il 18 dicembre 2026 è successo nella Home con la scelta del provider di un test: il proprietario non ha avuto il tempo di scegliere.

Ora le domande asincrone stanno in un elenco loro, che il turno non tocca. La scheda resta aperta dopo la fine del turno, dopo l'«accepted», dopo lo spegnimento dell'app-server per inattività e dopo un finale prematuro del modello. Il proprietario può rispondere, saltare o scrivere in chat, anche molto dopo. La risposta arriva a Codex una volta sola: entra nel turno in corso se c'è, altrimenti ne apre uno nuovo. Lì Codex legge le scelte e l'invito a riprendere il lavoro di prima senza chiedere di nuovo. Le istruzioni chiedono a Codex lo strumento che aspetta, e con quello asincrono di chiudere il turno senza scegliere da sé. Lo ha chiesto il proprietario, con una proposta della Home confermata il 19 dicembre 2026.

## Considered Options

- **Togliere a Codex lo strumento asincrono.** Viene dal catalogo del modello (`experimental_supported_tools`), non da un'opzione di Shinka: non c'è un modo sicuro di spegnerlo.
- **Contare solo sulle istruzioni.** Il proprietario ha già una memoria per aspettare la scelta, e non è bastata: serve una garanzia dell'app.
- **Tenere aperto il turno finché il proprietario risponde.** Codex ha già chiuso il suo turno: Shinka mostrerebbe un lavoro in corso che non c'è.

## Consequences

- Le domande di Claude e Gemini, e quelle bloccanti di Codex, restano legate al turno come prima: il modello le aspetta, e un turno interrotto le annulla.
- Una scheda asincrona si annulla solo quando la conversazione si chiude, per esempio al cambio di motore o al riavvio del nodo.
- Un messaggio scritto in chat mentre una scheda asincrona è aperta è la risposta, e non parte una seconda volta come messaggio a sé. Le domande bloccanti hanno la precedenza.
- Da Telegram si risponde come alle altre domande.
