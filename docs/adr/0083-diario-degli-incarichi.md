# 0083. Il diario di chi implementa nella chat della guida

Il proprietario vuole vedere il lavoro di chi implementa mentre la guida aspetta. Finora il dettaglio era raggiungibile solo dalla scheda della sessione (ADR 0051). Con più chat nello stesso progetto, gli eventi arrivavano sempre nella principale.

Il centro mantiene un solo incarico alla volta per progetto. Conserva separatamente l'identificativo della chat che lo ha affidato. Lì pubblica il diario, le attività, i permessi e le domande. Fermare una chat interrompe solo il suo incarico. Modello e routing di chi implementa restano scelte del progetto.

Il diario usa gli eventi comuni a tutti i motori. Per ciascun aggiornamento il centro archivia nella chat una riga sintetica con identificativo, modello e profilo, tempo trascorso e stato. Questo estende la parte archiviata prevista dall'ADR 0051. La riga riporta al massimo 140 caratteri della prima riga del messaggio pubblico o dell'errore, oppure indica l'operazione e il suo esito. Per letture e scritture si mostra il nome del file. Il diario esclude i ragionamenti, i comandi completi, i contenuti dei file e le uscite degli strumenti. I permessi mantengono le proprie schede. L'uscita dell'attività resta consultabile come prima.

L'interfaccia raccoglie gli aggiornamenti in una sola scheda per incarico, aperta mentre lavora. Mostra le ultime 50 righe come testo inerte, dalla più recente. Nessun aggiornamento diventa una risposta della guida.
