import assert from "node:assert/strict";
import { test } from "node:test";
import type { Estensione } from "../protocollo/estensioni.ts";
import type { LetturaDelModello } from "../protocollo/monitor-modelli.ts";
import type { ComandoPerNodo, RiferitoDalNodo } from "../protocollo/nodi.ts";
import { ID_AMBIENTE_DEL_CENTRO } from "./ambienti.ts";
import { leggiGiaLetto, MonitorDeiModelli } from "./monitor-modelli.ts";

const definizione = { tipo: "modello-locale" as const, comando: "llama-server", argomenti: [], variabili: {}, porta: 8080, modello: "qwen4", contesto: 98304, uscita: 16000, impegni: ["medium" as const] };

function estensione(nome: string, ambienti: { idAmbiente: string; inRete?: boolean }[]): Estensione {
  return { id: nome, nome, descrizione: "", definizione: { ...definizione, modello: nome }, chiavi: [], aggiunta: "", ambienti: ambienti.map((uno) => ({ idAmbiente: uno.idAmbiente, accesa: true, strumenti: [], provata: "", ...(uno.inRete === true ? { inRete: { indirizzo: "10.0.0.9" } } : {}) })) };
}

function lettura(nome: string, stato: LetturaDelModello["stato"] = "pronto"): LetturaDelModello {
  return { nome, modello: nome, stato, porta: 8080, misure: { fonti: [] }, console: { disponibile: true, righe: [{ n: 1, testo: "ok" }], ultima: 1 }, istanza: "i1" };
}

function banco(attivi: Record<string, boolean>) {
  const ascoltatori: ((idNodo: string, messaggio: RiferitoDalNodo) => void)[] = [];
  const mandati: { idAmbiente: string; comando: ComandoPerNodo }[] = [];
  const letture: { nome: string; opzioni: unknown }[] = [];
  let home = { permessi: "chiedi" as const, modello: "locale:qwen" as string | undefined };
  const monitor = new MonitorDeiModelli({
    ambienti: {
      stato: () => ({ ambienti: Object.entries(attivi).map(([id, attivo]) => ({ id, nome: id === ID_AMBIENTE_DEL_CENTRO ? "Unraid" : `Nodo ${id}`, attivo })) }) as never,
      inviaAlNodo: (idAmbiente, comando) => {
        if (attivi[idAmbiente] !== true) return false;
        mandati.push({ idAmbiente, comando });
        if (comando.tipo === "monitor-modello") {
          setImmediate(() => {
            for (const ascolta of ascoltatori) ascolta(idAmbiente, { tipo: "monitor-modello-esito", idRichiesta: comando.idRichiesta, lettura: lettura(comando.nome, "generazione") });
          });
        }
        return true;
      },
      iscriviRiferiti: (ascolta) => {
        ascoltatori.push(ascolta);
        return () => {};
      },
      iscriviScollegamenti: () => () => {},
    },
    locale: {
      lettura: async (nome, opzioni) => {
        letture.push({ nome, opzioni });
        return nome === "piccolo" ? lettura(nome) : undefined;
      },
    },
    estensioni: () => [estensione("qwen", [{ idAmbiente: "pc", inRete: true }]), estensione("piccolo", [{ idAmbiente: ID_AMBIENTE_DEL_CENTRO }, { idAmbiente: "pc" }])],
    home: (numero) => numero === 1 ? home : numero === 2 ? { ...home, modello: "locale:piccolo" } : undefined,
    progetto: (id) => (id === "p1" ? { idAmbiente: "pc", impostazioni: { permessi: "chiedi", modello: "locale:piccolo" }, chiImplementa: { modello: "locale:qwen" } } : undefined),
    attesaMs: 500,
  });
  return { monitor, mandati, letture, cambiaHome: (modello: string | undefined) => (home = { permessi: "chiedi", modello }) };
}

test("il monitor segue il modello della Home sul nodo che ospita il server, e lo dice se il nodo è scollegato (ADR 0079)", async () => {
  const { monitor, mandati, cambiaHome } = banco({ [ID_AMBIENTE_DEL_CENTRO]: true, pc: true });
  const della = await monitor.della("home", leggiGiaLetto("qwen:i1:7"));
  assert.partialDeepStrictEqual(della, { voci: [{ ruolo: "conversazione", nome: "qwen", idAmbiente: "pc", nomeAmbiente: "Nodo pc", stato: "generazione" }] });
  assert.partialDeepStrictEqual(mandati[0], { idAmbiente: "pc", comando: { tipo: "monitor-modello", nome: "qwen", istanza: "i1", dopo: 7 } });
  // Cambiata la scelta, il monitor segue la nuova; senza un modello locale lo dice.
  cambiaHome("claude-opus");
  assert.deepEqual(await monitor.della("home"), { voci: [], nota: "Questa conversazione non usa un modello locale: sceglilo nel menu del modello." });
  assert.equal(await monitor.della("non-c-e"), undefined);
  assert.partialDeepStrictEqual(await monitor.della("home~chat-2"), { voci: [{ nome: "piccolo", ruolo: "conversazione" }] });
  assert.equal(await monitor.della("home~chat-3"), undefined);

  const scollegato = banco({ [ID_AMBIENTE_DEL_CENTRO]: true, pc: false });
  assert.partialDeepStrictEqual(await scollegato.monitor.della("home"), { voci: [{ nome: "qwen", stato: "nodo-spento", dettaglio: "L'ambiente «Nodo pc» non è collegato." }] });
});

test("in un progetto: il suo modello nel suo ambiente, e chi implementa dove è in rete", async () => {
  const { monitor, mandati } = banco({ [ID_AMBIENTE_DEL_CENTRO]: true, pc: true });
  const della = await monitor.della("p1");
  assert.deepEqual(
    della?.voci.map((voce) => [voce.ruolo, voce.nome, voce.idAmbiente]),
    [
      ["conversazione", "piccolo", "pc"],
      ["chi-implementa", "qwen", "pc"],
    ],
  );
  assert.equal(mandati.length, 2);
  assert.deepEqual({ ...leggiGiaLetto("a:x:3,rotto,b:y:-1,c:z:0") }, { a: { istanza: "x", dopo: 3 }, c: { istanza: "z", dopo: 0 } });
});
