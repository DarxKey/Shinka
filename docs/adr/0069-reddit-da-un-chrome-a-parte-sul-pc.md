---
status: accepted
---

# Reddit da un Chrome a parte sul PC

Sostituisce l'[ADR 0068](0068-leggere-reddit-nel-browser-del-pc.md). Il 29 novembre 2026 il proprietario ha detto che la lettura di Reddit nel suo Chrome non funzionava mai. Il motivo: l'estensione Claude in Chrome rifiuta reddit.com, su qualunque subreddit («This site is not allowed due to safety restrictions»). È un suo blocco, che Shinka non deve aggirare con lei.

Prima di scegliere si sono provate le altre strade, e senza un account Reddit le blocca tutte:
- dal server di casa: prova in JavaScript, e l'API `.json` risponde 403;
- dal PC: «Welcome to Reddit»;
- dal browser del gateway: reCAPTCHA, anche sulla pagina di accesso;
- da un lettore esterno: «blocked due to a network policy».

L'API ufficiale, dalla Responsible Builder Policy di novembre 2025, non dà più accesso alle app nuove. Un Chrome normale con un profilo suo, in cui il proprietario è entrato una volta, legge invece il thread per intero. Il proprietario lo ha scelto: avviato solo quando serve, ridotto a icona, senza dover entrare ogni volta, per la Home e per i progetti.

## Decisioni

- **Il lettore sta nel nodo del PC Windows** (`src/nodo/lettore-reddit.ts`), dove c'è Chrome.
  - Usa un profilo a parte, `%LOCALAPPDATA%\Shinka\chrome-reddit`, con la porta di debug 9333 solo su 127.0.0.1.
  - Avvia quel Chrome ridotto a icona solo quando serve e lo guida con Playwright.
  - Ogni lettura apre una scheda, legge e la chiude; dopo cinque minuti senza letture Chrome si chiude.
  - La sessione resta nel profilo: il proprietario entra in Reddit una volta, nella finestra che il lettore apre.
- **Solo lettura.** Il lettore apre il link, legge post e commenti e, se servono i commenti, clicca soltanto i controlli che aprono altre risposte. Si ferma se la pagina esce da Reddit.
- **Quando tocca al proprietario.** Se Reddit chiede di entrare o una verifica, la finestra si mostra sul PC e la lettura si ferma: lo strumento lo dice. Non si aggira un CAPTCHA.
- **Il centro sceglie il PC** (`LettoriReddit`): quello indicato, o l'unico pronto. Un PC è pronto se il profilo c'è già. Se ce n'è più d'uno, si chiede al proprietario.
- **Uno strumento comune, `leggi_reddit`**, per la Home e per i progetti: lo stesso per tutti, su qualunque motore. Non chiede il consenso, perché legge e basta, come una pagina web. La risposta riporta:
  - il link originale;
  - il post e i commenti rientrati per livello;
  - se la lettura è parziale.

  Un thread che l'account non vede (rimosso, privato, inesistente) si distingue da un guasto.
- **Via la lettura dal Chrome con l'estensione**: lo strumento `leggi_reddit_in_chrome` e i suoi controlli nel nodo, che non potevano funzionare.

## Considered Options

- **Il browser del gateway con l'account.** Reddit mostra il reCAPTCHA già sulla pagina di accesso, e lì il proprietario non può risolverlo.
- **Il Chrome di tutti i giorni del proprietario, con Playwright.** Avrebbe voluto la porta di debug sul suo profilo, che Chrome non dà, e avrebbe toccato le sue sessioni.
- **Prendere i cookie dal suo Chrome.** Escluso: non si estraggono cookie né credenziali.
- **Servizi esterni o specchi di Reddit.** Bloccati anche loro, e mandano fuori i link.

## Consequences

- Reddit si legge solo con il PC Windows acceso, e con il nodo alla versione di oggi.
- Sul PC c'è un secondo profilo di Chrome, con un account Reddit dentro. Se Reddit lo limita, si cambia account e si rientra.
- Reddit può chiedere ogni tanto una verifica: allora il proprietario la risolve nella finestra.
- Il lettore dipende da come Reddit scrive la pagina (`shreddit-post`, `shreddit-comment`). Se cambia, il lettore dice che il thread non si vede e va aggiornato.
