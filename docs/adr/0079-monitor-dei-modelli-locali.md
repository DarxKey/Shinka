---
status: accepted
---

# Il monitor dei modelli locali

Il 14 dicembre 2026 il proprietario ha confermato una proposta della Home: un'estensione dell'interfaccia che, quando la conversazione usa un modello locale, mostri in diretta che cosa fa il server (llama.cpp) e le risorse che usa, sul modello del monitor della CLI di Strata. Doveva restare un'estensione dell'interfaccia (ADR 0057), con dal nucleo ciò che al ponte mancava.

## Decisioni

- **Il nodo legge, solo quando glielo si chiede** (`ModelliLocali.lettura`). Ogni server acceso da Shinka tiene fino a 400 righe diagnostiche di formato noto (`RigheDelServer`). Il filtro ammette stati e misure numeriche, scarta i campi di testo libero e gestisce anche i prefissi con orario della build Windows. Lo stato viene dalle righe di llama-server e dagli slot (`/slots`, solo numeri e vero/falso). Le metriche Prometheus (`/metrics`, con `--metrics`) aggiungono misure e il numero di richieste. Se il server segnala lavoro in corso senza indicare la fase, il monitor mostra «richiesta in corso». Il processo si misura al massimo ogni tre secondi. Il monitor può leggere le misure di un server acceso fuori da Shinka, secondo i permessi di quel server. Guardare il monitor non accende il modello e non prolunga il suo utilizzo.
- **Un'istanza per avvio**: chi guarda chiede le righe dopo l'ultima letta di quell'istanza; un server ripartito ricomincia da capo. Un server che non è partito resta come errore, con le sue righe, finché non ne parte un altro.
- **Il centro segue la conversazione** (`MonitorDeiModelli`, `GET /api/modelli-locali/monitor`): risolve la scheda selezionata e il modello di chi implementa. Chiede con `monitor-modello` all'ambiente che offre il server: quello della conversazione se ha il modello, altrimenti un ambiente collegato in cui è esposto in rete (ADR 0053). Se l'unico ambiente adatto è scollegato, lo indica.
- **L'estensione pronta** `monitor-modelli-locali` (in `docs/estensioni-pronte/`): una barra a destra con modello, nodo e stato, contesto e token al secondo, le risorse del nodo (processore, memoria, GPU, VRAM, temperatura) e del processo, e la console monospazio con le righe come testo. Si aggiorna ogni secondo e mezzo solo mentre la barra è aperta e si vede, e al cambio di conversazione o di istanza ricomincia senza nulla di prima. La Home la propone con `proponi_estensione_pronta`: entra con la scheda di sempre.
- Il ponte autorizza separatamente `GET /api/modelli-locali/risorse/:ambiente`. Usa il campione dell'ambiente e restituisce CPU, RAM e GPU. L'elenco dei processi, gli argomenti dei comandi e i container restano fuori dalla risposta.

## Conseguenze

- Le misure dipendono da come parte il server: con `--metrics` ci sono anche le medie di llama-server. Shinka non cambia gli argomenti di un modello: il proprietario può aggiungerlo.
- Un nodo di una versione precedente non conosce il monitor: la barra lo dice.
- Con un altro backend restano visibili le risorse del nodo e, se disponibile, il processo. La console e le misure del modello richiedono i formati diagnostici riconosciuti.
- Shinka Desktop usa la stessa barra quando è collegata al centro. Il lavoro offline del nodo non carica le estensioni dell'interfaccia del centro.
