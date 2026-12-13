---
status: accepted
---

# Titoli delle chat e domande asincrone

Il proprietario vuole riconoscere ogni scheda dall'argomento e rispondere alle scelte allo stesso modo con qualsiasi motore.

## Decisioni

- Il motore che sta già lavorando assegna un titolo con `intitola_chat`. La Home e i progetti offrono lo stesso strumento. Non serve un altro turno, né un modello separato. Il titolo è un evento della conversazione, perciò segue il suo archivio anche dopo un riavvio o un taglio. I numeri delle schede restano gli identificativi delle rotte (ADR 0052).
- Il canale ricava un titolo provvisorio dalla prima richiesta, anche per le chat già esistenti. Riaprendo un argomento prevale il titolo con cui era stato archiviato. Intitolare la scheda non cambia l'argomento né lo archivia.
- La scheda delle domande (ADR 0019) riceve anche le domande asincrone che Codex 0.177.3 inserisce in un messaggio strutturato. Il modello può continuare a lavorare. La scelta rientra nel turno in corso. I messaggi di testo senza domande strutturate rimangono testo.

## Conseguenze

Aggiungere uno strumento cambia l'impronta degli strumenti di Codex. Alla prima ripresa i thread precedenti continuano con gli ultimi scambi in un thread nuovo (ADR 0061). Un modello che non chiama lo strumento lascia il titolo provvisorio.
