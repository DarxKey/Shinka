import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  AmministratoreWindows,
  ATTIVITA_AMMINISTRATORE,
  ATTIVITA_CAMBIO,
  ATTIVITA_UTENTE,
  codificato,
  integritaAlta,
  scriptConConferma,
  scriptDelCambio,
  type EseguiProgramma,
} from "./amministratore-windows.ts";
import { AvvioConWindows, COLLEGAMENTO_DEL_NODO } from "./avvio-con-windows.ts";

const SCELTE = {
  cartella: "C:\\Users\\Io\\Shinka\\nodo",
  esecuzioneAutomatica: "C:\\Users\\Io\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Startup",
  powershell: "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
  utente: "PC\\Io",
};

/** Il testo di un `-EncodedCommand` contenuto in uno script. */
function decodifica(script: string): string {
  const trovato = /-EncodedCommand ([A-Za-z0-9+/=]+)/.exec(script);
  assert.ok(trovato !== null, "c'è un comando codificato");
  return Buffer.from(trovato[1] ?? "", "base64").toString("utf16le");
}

/** Whoami e schtasks finti: com'è il processo, e se c'è l'attività. */
function finto(elevato: boolean, attivita: boolean): EseguiProgramma {
  return async (programma) =>
    programma === "whoami.exe"
      ? { codice: 0, uscita: `Mandatory Label\\${elevato ? "High" : "Medium"} Mandatory Level Label S-1-16-${elevato ? "12288" : "8192"}` }
      : { codice: attivita ? 0 : 1, uscita: attivita ? ATTIVITA_AMMINISTRATORE : "ERRORE: impossibile trovare il file specificato." };
}

test("il livello di integrità alto si riconosce dai gruppi di whoami", () => {
  assert.equal(integritaAlta("Etichetta obbligatoria\\Livello obbligatorio alto  Etichetta  S-1-16-12288"), true);
  assert.equal(integritaAlta("Mandatory Label\\System Mandatory Level Label S-1-16-16384"), true);
  assert.equal(integritaAlta("Mandatory Label\\Medium Mandatory Level Label S-1-16-8192"), false);
  assert.equal(integritaAlta("S-1-16-122880"), false);
});

test("accendere: un'attività a ogni accesso con i diritti più alti al posto del collegamento, poi il cambio che ferma e fa ripartire", () => {
  const script = scriptDelCambio(SCELTE, true);
  assert.match(script, new RegExp(`Register-ScheduledTask -TaskName '${ATTIVITA_AMMINISTRATORE.replace(/[()]/g, "\\$&")}'.*-AtLogOn -User \\$utente.*-RunLevel Highest`));
  assert.match(script, /-ExecutionTimeLimit \(\[TimeSpan\]::Zero\)/, "l'icona non si ferma dopo tre giorni");
  assert.match(script, new RegExp(`Remove-Item -LiteralPath '.*${COLLEGAMENTO_DEL_NODO}'`));
  assert.match(script, /\$utente = 'PC\\Io'/);
  const cambio = decodifica(script.slice(script.indexOf("$azioneCambio")));
  assert.match(cambio, /^Start-Sleep -Seconds 4/, "il nodo risponde al centro prima di fermarsi");
  assert.match(cambio, /taskkill\.exe \/PID \$n\.ProcessId \/T \/F/);
  assert.match(cambio, /\$cartella = 'C:\\Users\\Io\\Shinka\\nodo'/, "ferma solo il nodo di questa cartella");
  assert.match(cambio, new RegExp(`Start-ScheduledTask -TaskName '${ATTIVITA_AMMINISTRATORE.replace(/[()]/g, "\\$&")}'`));
  assert.match(cambio, new RegExp(`Unregister-ScheduledTask -TaskName '${ATTIVITA_CAMBIO.replace(/[()]/g, "\\$&")}'`), "il cambio si toglie da sé");
});

test("spegnere: via l'attività, torna il collegamento, e si riparte come utente normale", () => {
  const script = scriptDelCambio(SCELTE, false);
  assert.match(script, new RegExp(`Unregister-ScheduledTask -TaskName '${ATTIVITA_AMMINISTRATORE.replace(/[()]/g, "\\$&")}'`));
  assert.match(script, /\$c\.Save\(\)/);
  assert.match(script, new RegExp(`Register-ScheduledTask -TaskName '${ATTIVITA_UTENTE.replace(/[()]/g, "\\$&")}'.*-RunLevel Limited`));
  assert.doesNotMatch(script.split("$azioneCambio")[0] ?? "", /-AtLogOn/);
  assert.match(decodifica(script.slice(script.indexOf("$azioneCambio"))), new RegExp(`Start-ScheduledTask -TaskName '${ATTIVITA_UTENTE.replace(/[()]/g, "\\$&")}'`));
});

test("gli apici nei percorsi restano testo", () => {
  const script = scriptDelCambio({ ...SCELTE, cartella: "C:\\Users\\D'Amico\\Shinka\\nodo" }, true);
  assert.match(script, /'C:\\Users\\D''Amico\\Shinka\\nodo'/);
});

test("il cambio parte con la conferma di Windows, e un rifiuto si riconosce", () => {
  const script = scriptConConferma(SCELTE, "Write-Output ciao");
  assert.match(script, /Start-Process -FilePath '.*powershell\.exe' -Verb RunAs -WindowStyle Hidden -Wait -PassThru/);
  assert.equal(decodifica(script), "Write-Output ciao");
  assert.equal(Buffer.from(codificato("è"), "base64").toString("utf16le"), "è");
});

test("leggere e cambiare: lo stato, la conferma data, quella negata, e niente da fare se è già così", async () => {
  const eseguiti: string[] = [];
  const con = (elevato: boolean, attivita: boolean, uscita: string) =>
    new AmministratoreWindows({
      ...SCELTE,
      esegui: finto(elevato, attivita),
      eseguiPowerShell: async (script) => {
        eseguiti.push(script);
        return { codice: uscita.startsWith("CAMBIO-PARTITO") ? 0 : 3, uscita };
      },
    });

  const normale = con(false, false, "CAMBIO-PARTITO");
  assert.deepEqual(await normale.leggi(), { attivo: false, elevato: false });
  assert.deepEqual(await normale.imposta(true), { attivo: true, riparte: true });
  assert.equal(normale.attivo, true);
  assert.equal(eseguiti.length, 1);
  assert.match(decodifica(eseguiti[0] ?? ""), /-RunLevel Highest/);

  const negato = con(false, false, "CONFERMA-NEGATA L'operazione è stata annullata dall'utente.");
  assert.match((await negato.imposta(true) as { motivo: string }).motivo, /conferma di Windows è stata rifiutata/);
  assert.equal(negato.attivo, false);

  const giaCosi = con(true, true, "CAMBIO-PARTITO");
  assert.deepEqual(await giaCosi.imposta(true), { attivo: true, riparte: false });
  assert.equal(eseguiti.length, 2, "nessuna conferma chiesta");
  assert.deepEqual(await giaCosi.imposta(false), { attivo: false, riparte: true });
});

test("come amministratore il nodo parte sempre a ogni accesso: «Avvia con Windows» lo dice e non si spegne", async () => {
  const startup = mkdtempSync(join(tmpdir(), "shinka-startup-"));
  let comeAmministratore = true;
  const avvio = new AvvioConWindows({ cartella: "C:\\nodo", esecuzioneAutomatica: startup, comeAmministratore: () => comeAmministratore, esegui: async () => ({ codice: 0, uscita: "" }) });
  assert.equal(avvio.attivo(), true);
  assert.match((await avvio.imposta(false) as { motivo: string }).motivo, /spegni prima «Come amministratore»/);
  comeAmministratore = false;
  assert.equal(avvio.attivo(), false);
  writeFileSync(join(startup, COLLEGAMENTO_DEL_NODO), "");
  assert.equal(avvio.attivo(), true);
});
