---
status: accepted
---

# Memoria, skill e nomi degli strumenti uguali per ogni motore

Seconda parte della proposta dell'8 dicembre 2026 (la prima è l'ADR 0076): cambiando modello nella stessa chat, il proprietario vuole le stesse capacità. Restavano tre differenze, viste con Gemini.

## Decisioni

- **La memoria al cambio di motore** (`src/nodo/motore.ts`). Prima arrivava al motore nuovo solo dentro gli ultimi scambi del passaggio, dove i messaggi lunghi si tagliano: una voce era arrivata «[tagliato]». Ora la conversazione tiene l'ultima memoria che ha ricevuto e la dà intera al motore nuovo, dopo la nota del passaggio; dagli scambi del passaggio la memoria si toglie (`senzaLaMemoria`, in `src/protocollo/memoria.ts`, che sa riconoscerla anche attaccata a un messaggio). Dopo un riavvio di Shinka la memoria si ridà comunque al primo messaggio, come prima.
- **Le skill** (`src/nodo/skill-agenti.ts`). Claude Code riceve le skill di Shinka e dei plugin come plugin; Antigravity CLI le legge da una cartella `.agents/skills` di una cartella della sessione. Shinka ne fa una copia in una cartella a parte, data alla sessione come cartella in più (`additionalDirectories` di ACP): le skill compaiono tra quelle di Gemini e tra i comandi «/». È una copia, perché il modello non cambi le skill vere fuori da `salva_skill`. A parità di nome vale quella di Shinka. Cambiate le skill, il programma riparte con la copia nuova al prossimo messaggio.
- **I nomi degli strumenti** (`src/nodo/nomi-degli-strumenti.ts`). Le istruzioni di Shinka restano scritte con i nomi di Claude Code; un motore che ha nomi diversi riceve in fondo una tabella che li traduce (AskUserQuestion → ask_question, Bash → run_command, ToolSearch che non c'è…). Per ora c'è quella di Gemini.

## Conseguenze

- Le skill di un plugin che usano i comandi propri di Claude Code (gli hook, gli agenti) restano solo di Claude.
- Codex non ha ancora la sua tabella dei nomi: le sue differenze vanno misurate come quelle di Gemini.
