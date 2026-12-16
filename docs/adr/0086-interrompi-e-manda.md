---
status: accepted
---

# «Interrompi e manda»: un messaggio che ferma il lavoro in corso e parte subito, con ogni motore

Mentre il motore lavora, un messaggio mandato con Invio entra nel turno in corso: Claude lo legge al passo successivo, cioè quando finisce il comando o la risposta che sta facendo; Codex lo riceve con `turn/steer`. Con un comando di dieci minuti, il messaggio aspetta dieci minuti. Ora, solo mentre il motore lavora e nel campo c'è qualcosa da mandare, sopra il campo compare «Interrompi e manda»: ferma il lavoro in corso, anche un comando lungo, e fa partire il messaggio in un turno suo. Invio resta com'è. Lo ha deciso il proprietario il 16 dicembre 2026.

La regola sta nel motore comune (`src/nodo/motore.ts`), non in quello di un modello: il messaggio aspetta che il motore dica che il turno interrotto è finito, poi parte. Ogni motore sa fermarsi (Claude con `interrupt`, Codex con `turn/interrupt`, Gemini con `session/cancel`) e dire la fine del turno: per questo vale per tutti, compresi i modelli locali.

## Considered Options

- **Ogni messaggio mandato durante il lavoro lo interrompe.** Un pulsante solo. Scartata dal proprietario: spesso il messaggio è un'aggiunta, e il lavoro va lasciato finire.
- **Solo mostrare che il messaggio aspetta il passo successivo.** Scartata: non risolve l'attesa di un comando lungo.
- **La priorità `now` dei messaggi dell'Agent SDK.** Provata con il Claude Code vero: il messaggio entra comunque dopo il comando in corso, che non si ferma. E vale solo per Claude.
- **Interrompere dall'interfaccia e poi mandare.** Nessun cambio al centro né al nodo. Scartata: se la pagina si chiude tra le due cose, il messaggio si perde, e l'ordine dipende dalla rete del telefono.

## Consequences

- Il messaggio compare nella chat quando il motore si è fermato, di solito dopo un attimo. Un messaggio mandato con Invio mentre il motore si sta fermando parte dopo, nell'ordine.
- Se il motore non dice entro quindici secondi che il turno è finito, il messaggio parte lo stesso ed entra nel turno.
- Un'interruzione chiesta mentre il motore sta ancora partendo vale lo stesso: Claude la ripete quando l'harness comincia a lavorare, Codex quando dice quale turno ha aperto, Gemini non manda il messaggio se la sessione non era ancora aperta.
- Ciò che lavora in sfondo non si ferma: si ferma il turno, come con il pulsante Interrompi.
- Un nodo di prima non conosce `subito`: il messaggio entra nel turno come con Invio, finché il nodo non si aggiorna.
- Funziona nella Home, nelle chat parallele e nei progetti; da Telegram e nei lavori programmati non c'è.
