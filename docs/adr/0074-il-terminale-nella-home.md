---
status: accepted
---

# Il terminale nella Home

Il 4 dicembre 2026 il proprietario ha chiesto il terminale anche nella Home, scegliendo in quale ambiente lanciarlo, e il tasto ▶ sui comandi che la Home scrive in chat. Fin qui il terminale e il ▶ c'erano solo nei progetti (ADR 0007).

## Decisioni

- **Uno per ambiente.** Il terminale della Home non è di nessun progetto: si riconosce da `home~` seguito dall'ambiente (`terminaleDellaHome`). Ogni ambiente ha il suo, e come quelli dei progetti resta acceso quando la pagina si chiude e chi torna ritrova ciò che è uscito.
- **Dalla cartella dell'utente.** Il centro manda al posto della cartella il segno `~` (`CARTELLA_DELL_UTENTE`), e chi tiene i terminali di quell'ambiente parte dalla cartella dell'utente di quella macchina. Un nodo di una versione precedente non conosce il segno e risponde che la cartella non c'è.
- **Il resto è quello dei progetti.** Stessi messaggi, stessa shell, stessi limiti; `TerminaliDeiProgetti` sa dove vive un terminale (`#dove`) sia per un progetto sia per la Home. La rotta è `/api/home/terminale?ambiente=`.
- **Nella pagina.** In testata alla Home un pulsante apre il terminale accanto alla chat; in cima, l'elenco degli ambienti, con quelli spenti non sceglibili. La scelta resta nel browser; senza una scelta vale l'ambiente del centro.
- **Il ▶ nella Home.** Un blocco di shell nella chat della Home ha il ▶ come nei progetti: apre il terminale della Home e vi scrive il comando, con Invio, nell'ambiente scelto lì. L'etichetta del pulsante dice in quale ambiente. Non passa dai permessi del modello: è il proprietario a lanciarlo.
- **La Home lo sa.** Le sue istruzioni dicono che il proprietario ha un terminale suo e che un comando da fargli lanciare va scritto in un blocco di shell.

## Conseguenze

- Il terminale della Home ha una sola scheda per ambiente, non quattro come un progetto.
- Negli argomenti archiviati, che si rileggono soltanto, il ▶ non c'è.
