---
status: accepted
---

# Il monitor dei modelli locali

Il 14 dicembre 2026 il proprietario ha confermato una proposta della Home: un'estensione dell'interfaccia che, quando la conversazione usa un modello locale, mostri in diretta che cosa fa il server (llama.cpp) e le risorse che usa, sul modello del monitor della CLI di Strata. Doveva restare un'estensione dell'interfaccia (ADR 0057), con dal nucleo ciò che al ponte mancava.

## Decisioni

- **Il nodo legge, solo quando glielo si chiede** (`ModelliLocali.lettura`). Ogni server acceso da Shinka tiene le sue ultime 400 righe (`RigheDelServer`), ripulite da colori e chiavi, senza le righe che possono contenere il testo di prompt e risposte (i log prolissi). Lo stato viene dalle righe di llama-server (carica, legge il prompt, scrive, fermo), dagli slot (`/slots`, solo numeri e vero/falso) e dalle metriche Prometheus (`/metrics`, solo con `--metrics`). Senza metriche, contesto e token al secondo vengono dalle righe, e la lettura dice che cosa manca. Il processo del server si misura con i processi di Shinka, ogni tre secondi al più. Un server acceso fuori da Shinka si vede senza righe; uno spento non si accende; la lettura non tiene acceso nessuno.
- **Un'istanza per avvio**: chi guarda chiede le righe dopo l'ultima letta di quell'istanza; un server ripartito ricomincia da capo. Un server che non è partito resta come errore, con le sue righe, finché non ne parte un altro.
- **Il centro segue la conversazione** (`MonitorDeiModelli`, `GET /api/modelli-locali/monitor`): il modello scelto nella Home o nel progetto, e chi implementa; l'ambiente che ospita il server, il suo se lì è acceso, altrimenti quello in cui è in rete (ADR 0053). Chiede al nodo con `monitor-modello`, e dice «nodo non collegato» se è spento.
- **L'estensione pronta** `monitor-modelli-locali` (in `docs/estensioni-pronte/`): una barra a destra con modello, nodo e stato, contesto e token al secondo, le risorse del nodo (processore, memoria, GPU, VRAM, temperatura) e del processo, e la console monospazio con le righe come testo. Si aggiorna ogni secondo e mezzo solo mentre la barra è aperta e si vede, e al cambio di conversazione o di istanza ricomincia senza nulla di prima. La Home la propone con `proponi_estensione_pronta`: entra con la scheda di sempre.

## Conseguenze

- Le misure dipendono da come parte il server: con `--metrics` ci sono anche le medie di llama-server. Shinka non cambia gli argomenti di un modello: il proprietario può aggiungerlo.
- Un nodo di una versione precedente non conosce il monitor: la barra lo dice.
- Un backend diverso da llama-server dà righe e processo, ma lo stato fine e le misure solo se scrive come llama-server.
