---
status: superseded by 0069
---

# Leggere Reddit nel Browser del PC

La Home a volte riceve dagli strumenti web solo la pagina di blocco di Reddit. Il proprietario ha chiesto di poter leggere il thread nella sessione di Chrome che usa già, anche per i commenti.

## Decisione

- La Home propone Chrome se la lettura sul web non rende disponibile il contenuto chiesto. Se il proprietario chiede Chrome, la Home passa subito alla scelta del PC. Usa il PC indicato, oppure quello disponibile se è uno solo. Se ce n'è più di uno chiede al proprietario di scegliere.
- `leggi_reddit_in_chrome` usa la conversazione a parte sul nodo dell'ADR 0063 e i permessi dell'ADR 0064. Lo strumento riceve il link e sa se servono i commenti. Il nodo indica se supporta questo lavoro. I nodi di prima continuano a offrire il Browser del PC per i lavori generici.
- In quel lavoro un controllo prima degli strumenti limita il browser alla navigazione verso il link richiesto in una scheda del lavoro e a due operazioni fisse. Una legge il testo della pagina. L'altra, abilitata quando sono richiesti i commenti, clicca un controllo riconoscibile per aprire altre risposte nel thread. Il codice lo scrive Shinka. Le azioni generiche di Chrome, il codice libero, i comandi e gli altri strumenti sono esclusi. Le operazioni nel browser usano la sessione già aperta e i consensi di sempre.
- Il resoconto della Home riporta il link originale e l'eventuale copertura parziale. Login, verifica e problemi di Chrome sono distinti da rimozione o accesso negato all'account, secondo quanto si vede nella pagina. Il proprietario completa le verifiche sul PC.

## Conseguenze

- Il lavoro dipende dalla disponibilità dell'estensione, dalla pagina resa da Reddit per quell'account e dai controlli per i commenti che Shinka riconosce. Può ottenere solo una parte della discussione.
- I link brevi vengono aperti in Chrome come si presentano. La lettura effettiva parte solo se la scheda arriva a un thread Reddit. Per i link diretti si verifica anche l'identificativo del thread.
