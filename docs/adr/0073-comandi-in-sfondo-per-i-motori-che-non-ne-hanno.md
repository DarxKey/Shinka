---
status: accepted
---

# Comandi in sfondo per i motori che non ne hanno

Il 4 dicembre 2026 il proprietario ha segnalato che con Codex un lavoro lungo lanciato in sfondo, per esempio uno scaricamento, va avanti per conto suo e Codex non viene a sapere quando finisce: doveva scrivergli lui per chiedere a che punto era. Con Claude non succede, perché Claude Code ha le sue attività in sfondo e riprende da solo. Mentre il pezzo si scriveva ha chiesto anche che non fosse solo per Codex, e ha dato una regola per il futuro.

## Decisioni

- **La regola.** Ciò che Shinka aggiunge si scrive per ogni motore, non per un modello: sta fuori dalla parte di un motore, e non sa quale c'è. Le funzioni in più che un motore ha di suo restano accese: non si spengono per uniformare.
- **Dove sta.** `src/nodo/in-sfondo.ts`, fuori da `src/nodo/codex/`: i comandi (`ComandiInSfondo`), gli strumenti (`strumentiInSfondo`), le istruzioni per il modello (`ISTRUZIONI_IN_SFONDO`) e il messaggio di fine (`messaggioDiFine`). Una conversazione di un motore senza attività in sfondo proprie li collega in poche righe. Oggi quel motore è Codex; Claude Code, anche con un modello locale, tiene le sue.
- **Tre strumenti**, nello spazio `sfondo`: `avvia_comando` avvia il comando nella shell dell'ambiente, dalla cartella del progetto, e torna subito con un identificativo; `leggi_comando` dice a che punto è e le ultime righe; `ferma_comando` lo ferma con ciò che ha avviato.
- **Alla fine Shinka lo dice.** Quando il comando finisce la conversazione riceve un messaggio «[Shinka] Il comando in sfondo…» con il codice di uscita e le ultime righe: apre un turno, o entra in quello in corso, e il modello riprende. In chat il proprietario legge una nota.
- **Il consenso.** Avviare chiede il consenso come un comando, secondo il modo dei permessi; leggere e fermare no.
- **Quanto vivono.** Vanno avanti quando l'app-server si spegne per inattività, e lo riaccendono alla fine. Si fermano quando la conversazione si chiude davvero: cambio di motore, progetto tolto, nodo che si ferma. Un comando fermato non risveglia nessuno. Al massimo sei per conversazione.

## Conseguenze

- Le conversazioni con Codex già cominciate hanno tre strumenti in più: alla prima ripresa continuano in un thread nuovo, con gli ultimi scambi (ADR 0061).
- Un riavvio del nodo, per esempio per un aggiornamento, perde i comandi in sfondo: il modello non riceve l'avviso.
- Nella pagina non c'è ancora l'elenco dei comandi in sfondo che girano, come c'è per le attività di Claude: si vede l'avvio tra le azioni e la nota alla fine.
