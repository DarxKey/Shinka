---
status: accepted
---

# Le estensioni che non partono si riprovano nella stessa chat, al messaggio dopo

Un'estensione può non partire all'avvio del processo di una conversazione: il vault è chiuso, il suo server non risponde in tempo, o cade appena partito. Fino a ora la chat restava senza quell'estensione finché il suo processo non si chiudeva, e al proprietario conveniva aprire una chat nuova. Ora ogni motore riferisce com'è andato ogni avvio delle estensioni (`src/nodo/estensioni-mancanti.ts`). Se qualcosa manca, il motore comune (`src/nodo/motore.ts`), prima del messaggio successivo del proprietario, fa ripartire il processo come quando cambiano le estensioni accese. Il processo riprende la stessa sessione e riprova. La chat dice una volta per motivo ciò che non è partito, con «Riprovo con il prossimo messaggio», e dice quando torna. Lo ha chiesto il proprietario il 17 dicembre 2026.

## Considered Options

- **Riprovare dentro il processo, con `setMcpServers` o `reconnectMcpServer` dell'Agent SDK.** Più leggero, ma solo per Claude: Codex e Gemini leggono i server all'avvio. La regola resta una per tutti.
- **Riprovare quando il vault si riapre.** Il caso più frequente, ma non l'unico: un server che non ha risposto in tempo o è caduto non ha un segnale da aspettare.
- **Un pulsante «Riattiva le estensioni».** Un passo in più per il proprietario, per una cosa che si può fare da sé.

## Consequences

- Il messaggio dopo un'estensione mancante parte qualche secondo più tardi, il tempo di far ripartire il processo. Finché l'estensione non parte, succede a ogni messaggio che apre un turno.
- A metà turno il processo non si ferma: il messaggio entra nel turno, e si riprova a quello dopo.
- Con Claude non si riprova mentre qualcosa lavora in background, perché far ripartire il processo lo fermerebbe: si riprova quando ha finito.
- Un server che cade dopo un avvio riuscito non viene visto: si riprova solo ciò che non è partito all'avvio.
- Con Codex, un app-server spento da Shinka non chiude più, finendo, il turno del messaggio arrivato subito dopo: valeva anche quando cambiavano le estensioni accese.
