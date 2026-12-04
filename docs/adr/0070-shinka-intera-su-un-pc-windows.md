---
status: accepted
---

# Shinka intera su un PC Windows

Il 4 dicembre 2026 il proprietario ha chiesto di poter installare il centro di Shinka, con la Home, anche su un PC Windows invece che su Docker. Lo vuole con un installer che metta insieme anche il nodo di quel PC. Dopo l'installazione, nella pagina Ambienti devono comparire l'ambiente della Home e quello del PC, già collegato. Anche se stanno sulla stessa macchina li vuole separati, perché un progetto nasce in un ambiente normale.

Ha scelto:
- il codice dalla copia pubblica su GitHub, come il fork per Docker (ADR 0059);
- tutto con il suo utente di Windows;
- l'avvio all'accesso.

## Decisioni

- **Una riga in PowerShell**: `irm https://raw.githubusercontent.com/DarxKey/Shinka/main/installazione/windows/installa.ps1 | iex`. Lo script:
  1. installa Node.js e Git con winget, se mancano;
  2. prende la copia pubblica con la sua storia (`git clone --bare`) e ne prepara la versione in funzione, con dipendenze e interfaccia, come `prepara-centro.sh` del fork;
  3. mette il guardiano fuori dalla versione;
  4. lancia, da quella versione, `src/centro/installazione-windows.ts`, che dispone il resto;
  5. installa le dipendenze, scrive i collegamenti in Esecuzione automatica, avvia tutto e stampa il codice di primo avvio.

  Si rilancia senza perdere dati, identità o versioni in funzione.
- **Tre pezzi, ciascuno sotto il suo guardiano**, nella cartella `~\Shinka`:
  - `centro\`: la Home, con il repository e il progetto Shinka. Riceve le versioni nuove dall'originale e si sviluppa come il fork.
  - `gateway\`: il vault, Telegram e il browser del gateway, alla stessa versione del centro. Si aggiorna con il sì dato al gateway.
  - `nodo\`: il nodo del PC, alla stessa versione, disposto come lo dispone il comando di una riga, con l'icona. Si aggiorna dal centro come gli altri nodi.
- **Il nodo è già accettato.** L'installazione crea la sua identità e scrive nel registro degli ambienti del centro la sua impronta (`registraNodoDellaMacchina`). Gli dà anche l'impronta del certificato dei nodi, che prepara prima che il centro parta.
  - Chi lancia l'installer ha in mano la macchina: è il proprietario. Per questo il nodo non passa dalla richiesta da approvare.
  - Si collega cifrato a `127.0.0.1`.
  - Nella pagina Ambienti compaiono «<PC> (Home)», l'ambiente del centro, e «<PC>», l'ambiente normale per i progetti, con la cartella `~\Shinka\Progetti`.
- **All'accesso a Windows.** «Shinka.lnk» in Esecuzione automatica lancia `avvia-shinka.ps1`, che avvia gateway e centro nascosti, ciascuno con le sole sue variabili e il suo registro. «Shinka nodo.lnk» avvia l'icona del nodo, come per ogni nodo Windows; se quel collegamento è già di un altro nodo, non si tocca.
- **Porte e rete.** Il centro usa la 7850, il gateway la 7851, l'anteprima la 7852, come su Docker; con `SHINKA_PORTA` si spostano tutte insieme. Di solito ascoltano su tutta la rete, perché il proprietario apre Shinka dal telefono; con `SHINKA_ASCOLTO=127.0.0.1` solo dal PC.
- **Una cartella con un nodo di un'altra Shinka non si tocca**: l'installer lo dice e chiede un'altra cartella.
- **Nelle Impostazioni**, «Un'altra installazione» mostra anche il comando per Windows.

## Considered Options

- **Il gateway con un utente Windows a parte.** Separato come su Docker, ma con un amministratore all'installazione e due profili da tenere. Il proprietario ha scelto lo stesso utente.
- **Centro e gateway come servizi di Windows, all'accensione.** Sarebbero raggiungibili anche prima dell'accesso, ma nella sessione 0, lontani dal nodo, e da installare come amministratore. Scelto l'accesso.
- **Un pacchetto scaricato da questa Shinka.** Senza sviluppo né aggiornamenti dall'originale.
- **L'ambiente del centro come unico ambiente del PC.** Più semplice, ma senza l'icona, la modalità amministratore, il lettore di Reddit e il resto di un nodo Windows; e il proprietario lo vuole separato.

## Consequences

- Con lo stesso utente, Claude, che lavora sul PC con quell'utente, può leggere i file del gateway: il gettone e la cartella dei dati. Il vault resta cifrato con la frase del proprietario. È diverso dall'installazione su Docker, e il proprietario lo ha scelto sapendolo.
- Shinka risponde solo mentre il PC è acceso e qualcuno è entrato in Windows.
- La prima volta Windows può chiedere se lasciar passare Node.js nella rete: va detto di sì sulle reti private.
- Provato dal vivo sul PC Windows, in una cartella e su porte di prova, con la copia pubblica più queste modifiche. Centro, gateway e nodo sono partiti, il nodo è entrato cifrato senza richiesta, e il centro ha lo sviluppo acceso con il guardiano.
