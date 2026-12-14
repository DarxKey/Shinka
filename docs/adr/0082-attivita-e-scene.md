# 0082. Attività e scene di lavoro

La barra laterale e la palette aprono due viste in comune fra Home e progetti. Riprendono la bacheca, le schede per turno e le conversazioni affiancate di [PandaCode](https://github.com/aicodeking/pandacode) con i controlli, i temi e gli stati di Shinka.

## Attività

La vista mostra una scheda per chat aperta. Si apre direttamente la conversazione indicata, anche quando due chat lavorano nello stesso progetto. Le richieste al proprietario hanno la precedenza. Seguono i lavori in corso, gli ultimi turni da rivedere e le chat a riposo. «Visto» vale fino alla prossima conclusione su quel browser. Non approva, ferma o archivia nulla.

Il centro espone una lettura autenticata senza cache HTTP. Usa i canali in memoria, con una sintesi incrementale per versione di archivio. Restituisce titolo, stato, modello, ambiente, strumento attivo in parole, durata ed esito del turno, senza corpo dei messaggi o argomenti degli strumenti. Come nell'ADR 0051 gli incarichi si vedono sulla principale del progetto. Anche i programmati in corso sono indicati sulla principale. La pagina rilegge ogni quattro secondi a richiesta conclusa e si ferma quando è nascosta. I messaggi nei riquadri usano i flussi in diretta di sempre.

## Riquadri e aspetto

Le scene conservano in questo browser il nome, lo sfondo e l'ordine di selezione di un massimo di quattro conversazioni. Con HTTP/1.1 restano così il collegamento per il quadro comune e uno per le richieste. Ogni riquadro usa la chat esistente e la sua bozza. Sul telefono si dispongono in verticale. Togliere una chat dalla scena non chiude la conversazione.

La principale segue la Home o il progetto. Per le parallele la chiave comprende la versione dell'archivio. Una parallela chiusa e rimpiazzata con lo stesso numero non prende il posto di quella salvata. Se la versione cambia, ad esempio dopo un taglio della storia, si può riaggiungere la chat. Lo sfondo si sceglie anche in Aspetto. I paesaggi sono disegnati in CSS senza richieste a servizi esterni.
