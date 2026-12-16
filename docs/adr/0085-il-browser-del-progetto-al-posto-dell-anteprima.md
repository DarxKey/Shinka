---
status: accepted
---

# La scheda Anteprima diventa il browser del progetto, e i service worker non restano sulla sua porta

La scheda Anteprima accanto alla chat diventa «Browser»: una barra degli indirizzi in cui il proprietario scrive la porta dell'applicazione (`5173`, `localhost:5173/pagina`) o un sito che l'ambiente del progetto raggiunge (`192.168.1.10:8080`, `https://nas.lan`). Le pagine non le chiede il browser del proprietario né il centro: le chiede il nodo dell'ambiente del progetto, come già per l'applicazione (ADR 0007), e arrivano attraverso la porta dell'anteprima. Il pulsante di una proposta di Claude apre il browser sull'applicazione. Lo ha deciso il proprietario il 16 dicembre 2026.

Sulla porta dell'anteprima passano siti diversi con la stessa origine. Una PWA vi aveva registrato il suo service worker, che da allora rispondeva al posto di ogni altro sito: il proprietario vedeva sempre la stessa applicazione, qualunque progetto aprisse. Ora a ogni richiesta dello script di un service worker la porta risponde con uno che si toglie da solo appena attivo. Se ne ha sostituito uno rimasto, ricarica le pagine che quello serviva.

## Considered Options

- **Un riquadro che carica l'indirizzo direttamente nel browser del proprietario.** Nessun passaggio dall'ambiente. Scartata: da `https://` il browser blocca gli indirizzi `http` della rete (contenuto misto), molti siti non si lasciano incorniciare, e dal telefono in VPN i siti della rete del PC non si raggiungono.
- **Un vero browser nell'app desktop (webview di Electron).** Senza i limiti di una pagina web. Rimandata: è un pezzo dell'app desktop, e la barra via ambiente funziona già anche lì e dal telefono.
- **Rifiutare con un 404 la registrazione dei service worker.** Impedisce i nuovi, ma un service worker già registrato resta finché il browser non decide di toglierlo: non avrebbe liberato il proprietario da quello della PWA.
- **Cancellare i dati del sito (`Clear-Site-Data`) a ogni cambio di sito.** Toglie i service worker, ma anche i dati che le applicazioni salvano nel browser, come i salvataggi di un gioco.
- **Una porta, cioè un'origine, per ogni sito.** Ogni sito con i suoi cookie e i suoi service worker. Scartata per ora, come nell'ADR 0007: ogni porta va pubblicata sul container e sul firewall.

## Consequences

- La sessione del proprietario apre attraverso un ambiente qualunque sito che quell'ambiente raggiunge, con l'indirizzo di quella macchina: un apparecchio della rete di casa, un servizio su un'altra porta, un sito su internet. Claude non lo usa: come l'anteprima, il browser del progetto è del proprietario.
- Un certificato fatto in casa si accetta solo per gli indirizzi della rete locale: privati, della macchina stessa, o con un nome senza dominio o in `.lan`, `.local`, `.home.arpa`, `.internal`. Per un sito su internet il certificato deve essere valido. I WebSocket verso un sito `https` con un certificato fatto in casa non si aprono.
- Un rinvio verso lo stesso sito resta nel browser del progetto. Uno verso un altro sito, anche solo da `http` a `https`, porta il riquadro direttamente a quel sito, dal browser del proprietario: per un apparecchio che passa a `https`, l'indirizzo si scrive con `https://`.
- La barra mostra ciò che si è aperto, non le pagine su cui si naviga dentro il riquadro: il riquadro è un'altra origine, e la pagina di Shinka non le vede.
- Nel browser del progetto una PWA non si installa e non lavora senza rete: per provare il suo service worker si apre l'applicazione con il suo indirizzo, fuori da Shinka.
- Il nodo chiede le pagine con `node:http` e `node:https`: il corpo arriva com'è, anche compresso, e lo decomprime il browser.
- Un nodo di prima non conosce le origini: per un sito che non è su `localhost` riceve la porta 0 e rifiuta la richiesta, invece di chiedere la pagina a `localhost`. Il browser del progetto apre altri siti solo dopo l'aggiornamento del nodo dell'ambiente.
- Valgono le conseguenze dell'ADR 0007: una sola anteprima aperta in tutto Shinka, i cookie di Shinka tolti, quelli dei siti in comune tra loro.
