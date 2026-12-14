---
status: accepted
---

# I modelli locali nelle Impostazioni

Il 4 dicembre 2026 il proprietario ha osservato che Qwen compariva tra le estensioni, come «modello locale», mentre è un modello: lo voleva accanto a Claude e a Codex. Ha chiesto anche di poterne avere più d'uno, aggiunti dalla Home oppure da sé, e di poter indicare un server già acceso a un indirizzo. Dopo uno studio di fattibilità ha scelto:
- i modelli locali stanno solo nelle Impostazioni, non più nella pagina Estensioni;
- per ogni modello si scelgono gli ambienti in cui compare;
- nel primo pezzo solo server che parlano come l'API di Anthropic, usati con Claude Code;
- la chiave di un server a un indirizzo sta nel vault.

Il lavoro è in due pezzi. Questo ADR decide il primo, lo spostamento; il server a un indirizzo avrà il suo.

## Decisioni

- **Una sezione «Modelli locali» nelle Impostazioni**, dopo il motore e prima degli accessi: l'elenco dei modelli, ciascuno con ciò che aveva nella pagina Estensioni (ambienti in cui è acceso, risposta massima, «In rete», togli), e il modulo «Aggiungi un modello locale».
- **Fuori dalla pagina Estensioni e dal file di esportazione.** La pagina Estensioni non li elenca più, e `Estensioni.daEsportare` li salta: un modello locale è legato alla macchina che lo serve, con i suoi percorsi.
- **Nel registro restano dove sono.** Un modello locale resta una voce dell'elenco delle estensioni del centro, di tipo `modello-locale`: così non cambiano il file dei dati, ciò che i nodi ricevono, il valore `locale:<nome>` salvato nei progetti, né il protocollo. Qwen passa alla sezione nuova senza migrazione. Per il proprietario è un modello; che dentro condivida il registro con le estensioni è un dettaglio.
- **Dal modulo senza scheda.** Il proprietario scrive nome, ambiente, programma, argomenti, porta, nome del modello e contesto (`POST /api/modelli-locali`, `Estensioni.aggiungiModelloLocale`). I controlli sono quelli della proposta; l'ambiente avvia il server una volta e il modello entra nell'elenco, acceso lì, solo se risponde. Non c'è una scheda da confermare, perché l'ha scritto lui. La risposta massima parte da 16.000 token, o metà del contesto se è meno, e si cambia dopo; l'impegno è uno solo.
- **Dalla Home resta la scheda**, come per ogni proposta: dice «Modello locale da aggiungere» e, accesa, rimanda alle Impostazioni.

## Conseguenze

- La scelta delle estensioni di un progetto filtra strumenti e plugin. Anche con l'elenco vuoto, la guida e chi implementa possono scegliere e usare i modelli dell'ambiente, compresi quelli condivisi con il centro (ADR 0053).
- Le rotte per accendere, spegnere, togliere, mettere in rete e cambiare la risposta massima restano sotto `/api/estensioni/`: le usa la sezione nuova.
- Un file di estensioni esportato da una versione precedente può contenere un modello locale: importato, viene proposto con la sua scheda come prima.
- Il modulo non chiede variabili d'ambiente né più impegni: per quelli il modello si chiede alla Home.
