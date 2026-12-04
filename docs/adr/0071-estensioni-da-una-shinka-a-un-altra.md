---
status: accepted
---

# Le estensioni da una Shinka a un'altra

Il 4 dicembre 2026 il proprietario ha chiesto di poter esportare le estensioni e importarle in un'altra istanza di Shinka, per esempio quella installata su un PC Windows (ADR 0070) o un fork (ADR 0059). Ha scelto:
- tutte e due i tipi, le estensioni dei motori e quelle dell'interfaccia;
- un file da scaricare e caricare;
- all'arrivo, una scheda da confermare per ciascuna.

## Decisioni

- **Un file JSON** (`src/protocollo/scambio-estensioni.ts`, formato `shinka-estensioni`, versione 1). Contiene:
  - delle estensioni dei motori, nome, descrizione, definizione e i **nomi** delle chiavi che vogliono dal vault;
  - delle estensioni dell'interfaccia, la richiesta per intero: tema, pagine con il loro HTML, pulsanti, comandi, parti, API.

  Non contiene i valori delle chiavi, gli ambienti in cui sono accese, gli esiti delle prove o le chiavi dei modelli in rete. Un plugin viaggia con il repository e il commit a cui è fermo.
- **Esportare**, dalla pagina Estensioni, sezione «Portale in un'altra Shinka»: si tolgono quelle che non servono e si scarica il file (`POST /api/estensioni/esportazione`).
- **Importare**, dalla stessa sezione: si sceglie l'ambiente in cui provare quelle dei motori e si carica il file (`POST /api/estensioni/importazione`). Ciascuna passa dalla strada di sempre:
  - quelle dei motori, da `Estensioni.proponi`, con i controlli di una proposta della Home: nome, segreti nella definizione, plugin riletto dal suo repository a quel commit;
  - quelle dell'interfaccia, da `EstensioniInterfaccia.proponi`.

  Nella Home compare una scheda per ciascuna, e nulla entra senza la conferma. La scheda dice quali chiavi mettere nel vault. Ciò che non si può proporre (già in elenco uguale, scheda già aperta, nome non valido) la pagina lo dice, voce per voce.
- **Il file si controlla per intero prima di proporre qualcosa**: uno che non è di Shinka, rovinato o di una versione più nuova non propone niente.

## Considered Options

- **Un collegamento diretto tra due Shinka.** Due installazioni spesso non si vedono, e servirebbe un'autorizzazione tra loro.
- **Importare tutto spento nell'elenco.** Un'estensione esegue programmi, o codice nella pagina di Shinka: la scheda è il momento in cui il proprietario dell'altra installazione decide.
- **Portare anche le chiavi, cifrate.** Le chiavi restano nel vault di ciascuna installazione, come per la copia di sicurezza del vault (ADR 0042).

## Consequences

- Un modello locale arriva con i percorsi della macchina da cui viene: se nell'altra il programma sta altrove, la prova non parte e la scheda lo dice.
- Un'estensione dell'interfaccia importata vale come una scritta dalla Home: le sue pagine si vedono in anteprima dalla scheda prima di confermarla.
- Le schede arrivano nell'argomento aperto della Home.
