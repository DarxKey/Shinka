---
status: accepted
---

# Shinka raccoglie gli strumenti MCP per i motori che non li accettano tutti

L'8 dicembre 2026 il proprietario ha confermato una proposta di sviluppo della Home: Shinka deve fare da harness uniforme, così che cambiare modello nella stessa chat dia le stesse capacità. Provando Gemini nella Home erano emerse quattro differenze; questo ADR decide le prime due: gli strumenti che mancavano e le domande interattive.

## Che cosa si è saputo

- Non erano gli schemi. Provati uno per uno con Antigravity CLI: `propertyNames`, `additionalProperties`, tipi multipli, interi enormi, `anyOf`, `oneOf`, `$ref` e `const` passano tutti.
- Antigravity toglie, senza dirlo, gli strumenti troppo lunghi: con due server, una descrizione di 1500 caratteri passa e una di 3000 no; uno schema di 2860 caratteri passa e uno di 3200 no. Per questo mancavano `avvia_stack`, `proponi_estensione` e `proponi_estensione_interfaccia` di Shinka, e 19 strumenti su 24 di Notion.
- La domanda a scelta di Gemini (`ask_question`) arriva al client come `elicitation/create` di ACP, se il client dice di saperlo fare: un modulo con una proprietà per domanda, le scelte in `oneOf` e un campo `_other` per la risposta scritta.

## Decisioni

- **Shinka raccoglie gli strumenti** (`src/nodo/raccolta-strumenti.ts`, che non sa quale motore c'è): si collega lei, come client MCP, ai suoi server, a quello dei comandi in sfondo e alle estensioni, locali o remote, e li offre di nuovo al motore, uno spazio per server. Con Gemini passano tutti dal ponte (ADR 0075); le estensioni non vanno più direttamente ad Antigravity, e così funzionano anche quelle remote.
- **Gli strumenti troppo lunghi** (descrizione più schema oltre 2500 caratteri) non si dichiarano: lo spazio `estesi` ha `descrivi_strumento`, che dice che cosa fa uno di loro e il suo schema, e `usa_strumento`, che lo chiama. Le istruzioni del motore ne hanno l'indice, con la prima frase di ciascuno. In chat, e per i permessi, una chiamata con `usa_strumento` vale come quella dello strumento vero; `descrivi_strumento` non chiede nulla.
- **Le domande di Gemini** si mostrano con la scheda delle domande di Shinka, come quelle di Claude e di Codex. La risposta torna come valore della scelta; una risposta scritta, anche in chat, va nel campo libero. L'azione `ask_question` non compare in chat: c'è la scheda.

## Conseguenze

- Un modello deve chiamare uno strumento in due passi quando è troppo lungo. Provato con Gemini vero: ha letto lo schema e l'ha chiamato da solo.
- Il limite di Antigravity è misurato, non dichiarato da Google: se cambia, basta cambiare `MISURA_DIRETTA`.
- Claude e Codex non cambiano: ricevono gli strumenti come prima.
