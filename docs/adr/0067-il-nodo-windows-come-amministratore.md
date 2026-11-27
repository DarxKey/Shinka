---
status: accepted
---

# Il nodo Windows come amministratore

Il 27 novembre 2026 il proprietario ha confermato una proposta della Home: sul PC ATES il nodo non riusciva a fermare il servizio Parsec, che gira come SYSTEM («Accesso negato»). Il nodo di un PC Windows gira come l'utente, con il livello di integrità medio: anche se l'utente è un amministratore, i suoi comandi non hanno i diritti per i servizi, i processi di sistema e le impostazioni del computer. Il proprietario ha chiesto di poter far partire il nodo con i privilegi elevati.

## Decisioni

- **Una scelta per ambiente, spenta all'inizio.** Nella pagina Ambienti, per un nodo Windows installato con il comando di una riga, c'è «Come amministratore».
  - Accenderla mostra prima un avviso: il nodo, e Claude con lui, può fare tutto su quel PC; i modi dei permessi restano.
  - Spegnerla non chiede avvisi.
- **Il sì lo dà Windows, sul PC.** Il nodo non ha i diritti per accendere la modalità da sé, e non deve averli. Avvia uno script con la conferma di Windows (UAC, `Start-Process -Verb RunAs`); finché il proprietario non la dà sul PC non cambia nulla. Un rifiuto, o tre minuti senza risposta, si dicono nella pagina.
- **Attività pianificate al posto del collegamento** (`src/nodo/amministratore-windows.ts`). Lo script con i diritti di amministratore prepara le attività:
  - «Shinka nodo (amministratore)»: a ogni accesso dell'utente avvia l'icona del nodo con i diritti più alti, senza chiedere conferma. Prende il posto del collegamento in Esecuzione automatica, che si toglie. L'icona avvia il guardiano, il guardiano il nodo: i diritti passano a tutti, anche dopo un aggiornamento. È senza limite di durata: per difetto Windows fermerebbe l'attività dopo tre giorni.
  - «Shinka nodo (cambio)»: dopo qualche secondo, il tempo che il nodo risponda al centro, ferma l'icona e il nodo di quella cartella e li fa ripartire nel modo nuovo; poi si toglie da sé. Lo fa un'attività, e non lo script, perché lo script, figlio del nodo, morirebbe insieme a lui.
  - «Shinka nodo (utente)»: tornando indietro, fa ripartire l'icona come utente normale, perché un processo con i diritti di amministratore non sa avviarne uno senza. Torna anche il collegamento in Esecuzione automatica.
  - I comandi delle attività stanno nelle attività stesse (`-EncodedCommand`), non in file che l'utente potrebbe cambiare.
- **Lo stato si vede.** Il nodo dice, quando si presenta:
  - se la modalità è accesa, cioè se c'è l'attività;
  - se il processo è davvero elevato (`whoami /groups`, livello S-1-16-12288).

  La pagina Ambienti lo scrive in parole. La Home lo legge in `elenca_ambienti`: sa se lì può fermare un servizio, o se deve chiedere al proprietario.
- **«Avvia con Windows»** resta acceso finché c'è la modalità amministratore: lì il nodo parte sempre a ogni accesso, e per spegnerlo si spegne prima l'altra.
- **Il comando di una riga** su un PC in modalità amministratore va lanciato in un PowerShell aperto come amministratore, perché da utente normale non può fermare il nodo; lo dice e si ferma. Lanciato così, tiene l'attività e riparte con lei.

## Considered Options

- **Il nodo come servizio di Windows, con l'utente SYSTEM.** Avrebbe i diritti pieni, ma gira nella sessione 0, senza l'icona, senza lo schermo dell'utente (Unity, Blender, Chrome), e con un altro profilo: altri accessi di Claude, altre cartelle.
- **La conferma di Windows a ogni avvio.** Il nodo non partirebbe da solo dopo un riavvio del PC finché qualcuno non risponde.
- **Una sola attività anche in modalità normale.** Avrebbe cambiato tutti i PC già preparati; il collegamento in Esecuzione automatica resta dove la modalità è spenta.

## Consequences

- In modalità amministratore i comandi di Claude su quel PC hanno i diritti pieni: i modi dei permessi restano l'unica difesa, e in «Senza permessi» non ce n'è nessuna. L'avviso lo dice.
- I file del nodo stanno nella cartella dell'utente: un programma che gira come utente potrebbe cambiarli e ottenere i diritti di amministratore al prossimo avvio del nodo. È il prezzo della scelta, ed è scritto qui.
- Se l'utente di Windows non è un amministratore, la conferma chiede le credenziali di un amministratore, ma l'attività parte con i diritti dell'utente: la pagina dice che il nodo dovrebbe girare come amministratore e non lo è.
- Sul PC qualcuno deve rispondere alla conferma di Windows: da remoto serve un programma che mostri anche il desktop sicuro (Parsec lo fa, con il suo servizio).
- La conferma vera di Windows e le attività vere non sono provate in questo ambiente: lo sono gli script con PowerShell 5.1 vero, letti e non eseguiti, e tutto il resto con un nodo finto.
