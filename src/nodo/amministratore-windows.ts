/**
 * Il nodo di un PC Windows come amministratore (ADR 0067). Di solito il nodo gira come l'utente, con i
 * diritti normali: non può fermare un servizio di sistema né toccare le impostazioni del computer.
 * Il proprietario può farlo partire come amministratore, dalla pagina degli ambienti.
 *
 * Tre attività pianificate di Windows, con il nome che comincia per «Shinka nodo»:
 * - «(amministratore)»: a ogni accesso avvia l'icona del nodo con i diritti più alti, senza chiedere
 *   conferma; c'è solo in modalità amministratore, al posto del collegamento in Esecuzione automatica;
 * - «(cambio)»: ferma il nodo e la sua icona e li fa ripartire nel modo nuovo; si toglie da sé;
 * - «(utente)»: fa ripartire l'icona come utente normale, quando si torna indietro.
 *
 * Crearle chiede i diritti di amministratore: il nodo le fa creare a uno script avviato con la conferma
 * di Windows (UAC), che il proprietario dà sul PC. Senza quel sì non cambia nulla.
 */

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, win32 } from "node:path";
import type { StatoAmministratore } from "../protocollo/nodi.ts";
import { COLLEGAMENTO_DEL_NODO, type EseguiPowerShell } from "./avvio-con-windows.ts";

export const ATTIVITA_AMMINISTRATORE = "Shinka nodo (amministratore)";
export const ATTIVITA_CAMBIO = "Shinka nodo (cambio)";
export const ATTIVITA_UTENTE = "Shinka nodo (utente)";

/** Quanto si aspetta la risposta del proprietario alla conferma di Windows. */
const ATTESA_CONFERMA_MS = 170_000;

/** Esegue un programma e dice com'è finito; nei test, uno finto. */
export type EseguiProgramma = (programma: string, argomenti: string[], tempoMs: number) => Promise<{ codice: number; uscita: string }>;

const programmaVero: EseguiProgramma = (programma, argomenti, tempoMs) =>
  new Promise((risolvi) => {
    execFile(programma, argomenti, { windowsHide: true, timeout: tempoMs }, (errore, stdout, stderr) =>
      risolvi({ codice: errore === null ? 0 : typeof errore.code === "number" ? errore.code : 1, uscita: `${stdout}${stderr}`.trim() }),
    );
  });

/** Una stringa per PowerShell tra apici singoli. */
function tra(testo: string): string {
  return `'${testo.replaceAll("'", "''")}'`;
}

/** Uno script per `-EncodedCommand`: UTF-16LE in base64, così nessun carattere va protetto. */
export function codificato(script: string): string {
  return Buffer.from(script, "utf16le").toString("base64");
}

/** Vero se l'uscita di `whoami /groups` dice un livello di integrità alto o di sistema. */
export function integritaAlta(uscitaWhoami: string): boolean {
  return /S-1-16-(12288|16384)\b/.test(uscitaWhoami);
}

export interface OpzioniAmministratore {
  /** La cartella del nodo: quella con guardiano\, shinka\ e dati-nodo\. */
  cartella: string;
  /** La cartella Esecuzione automatica dell'utente. */
  esecuzioneAutomatica: string;
  /** Il programma di Windows PowerShell. */
  powershell: string;
  /** L'utente di Windows per cui il nodo parte: dominio\nome. */
  utente: string;
  esegui?: EseguiProgramma;
  eseguiPowerShell?: EseguiPowerShell;
}

/**
 * Lo script che, con i diritti di amministratore, prepara le attività e fa partire il cambio.
 * Gli argomenti dell'icona e il cambio stanno dentro le attività, non in file che l'utente può cambiare.
 */
export function scriptDelCambio(o: Pick<OpzioniAmministratore, "cartella" | "esecuzioneAutomatica" | "powershell" | "utente">, attivo: boolean): string {
  const icona = win32.join(o.cartella, "guardiano", "icona-windows.ps1");
  const argomentiIcona = `-NoProfile -ExecutionPolicy Bypass -STA -WindowStyle Hidden -File "${icona}"`;
  const collegamento = win32.join(o.esecuzioneAutomatica, COLLEGAMENTO_DEL_NODO);
  const daAvviare = attivo ? ATTIVITA_AMMINISTRATORE : ATTIVITA_UTENTE;
  // Il cambio: aspetta che il nodo abbia risposto al centro, ferma icona e nodo di questa cartella
  // con ciò che hanno avviato, e fa ripartire l'icona nel modo nuovo. Poi si toglie.
  const cambio = [
    "Start-Sleep -Seconds 4",
    `$cartella = ${tra(o.cartella)}`,
    "$icone = @(Get-CimInstance Win32_Process -Filter \"Name = 'powershell.exe'\" | Where-Object { $_.CommandLine -match 'icona-windows\\.ps1' -and $_.CommandLine -like \"*$cartella*\" })",
    "foreach ($i in $icone) { Stop-Process -Id $i.ProcessId -Force -ErrorAction SilentlyContinue }",
    "$nodi = @(Get-CimInstance Win32_Process -Filter \"Name = 'node.exe'\" | Where-Object { $_.CommandLine -match 'guardiano[\\\\/]avvio-nodo\\.ts' -and $_.CommandLine -like \"*$cartella*\" })",
    "foreach ($n in $nodi) { & taskkill.exe /PID $n.ProcessId /T /F | Out-Null }",
    "Start-Sleep -Seconds 2",
    `Start-ScheduledTask -TaskName ${tra(daAvviare)}`,
    `Unregister-ScheduledTask -TaskName ${tra(ATTIVITA_CAMBIO)} -Confirm:$false -ErrorAction SilentlyContinue`,
  ].join("\n");
  return [
    "$ErrorActionPreference = 'Stop'",
    `$utente = ${tra(o.utente)}`,
    `$regole = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew`,
    `$icona = New-ScheduledTaskAction -Execute ${tra(o.powershell)} -Argument ${tra(argomentiIcona)} -WorkingDirectory ${tra(o.cartella)}`,
    ...(attivo
      ? [
          // A ogni accesso, con i diritti più alti e senza chiedere: al posto del collegamento in Esecuzione automatica.
          `Register-ScheduledTask -TaskName ${tra(ATTIVITA_AMMINISTRATORE)} -Description 'Nodo di Shinka, come amministratore' -Action $icona -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $utente) -Principal (New-ScheduledTaskPrincipal -UserId $utente -LogonType Interactive -RunLevel Highest) -Settings $regole -Force | Out-Null`,
          `Remove-Item -LiteralPath ${tra(collegamento)} -Force -ErrorAction SilentlyContinue`,
        ]
      : [
          `Unregister-ScheduledTask -TaskName ${tra(ATTIVITA_AMMINISTRATORE)} -Confirm:$false -ErrorAction SilentlyContinue`,
          // Si torna al collegamento in Esecuzione automatica, come lo scrive il comando di una riga.
          "$shell = New-Object -ComObject WScript.Shell",
          `$c = $shell.CreateShortcut(${tra(collegamento)})`,
          `$c.TargetPath = ${tra(o.powershell)}`,
          `$c.Arguments = ${tra(argomentiIcona)}`,
          `$c.WorkingDirectory = ${tra(o.cartella)}`,
          "$c.WindowStyle = 7",
          "$c.Description = 'Nodo di Shinka'",
          "$c.Save()",
          // Per ripartire subito come utente normale: un processo amministratore non sa avviarne uno senza diritti.
          `Register-ScheduledTask -TaskName ${tra(ATTIVITA_UTENTE)} -Description 'Nodo di Shinka, riavvio come utente normale' -Action $icona -Principal (New-ScheduledTaskPrincipal -UserId $utente -LogonType Interactive -RunLevel Limited) -Settings $regole -Force | Out-Null`,
        ]),
    `$azioneCambio = New-ScheduledTaskAction -Execute ${tra(o.powershell)} -Argument ${tra(`-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -EncodedCommand ${codificato(cambio)}`)}`,
    `Register-ScheduledTask -TaskName ${tra(ATTIVITA_CAMBIO)} -Description 'Nodo di Shinka, cambio di modalità' -Action $azioneCambio -Principal (New-ScheduledTaskPrincipal -UserId $utente -LogonType Interactive -RunLevel Highest) -Settings $regole -Force | Out-Null`,
    `Start-ScheduledTask -TaskName ${tra(ATTIVITA_CAMBIO)}`,
  ].join("\n");
}

/** Lo script che il nodo esegue lui: avvia il cambio con la conferma di Windows, e aspetta com'è finito. */
export function scriptConConferma(o: Pick<OpzioniAmministratore, "powershell">, cambio: string): string {
  return [
    "try {",
    `  $p = Start-Process -FilePath ${tra(o.powershell)} -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList ${tra(`-NoProfile -ExecutionPolicy Bypass -EncodedCommand ${codificato(cambio)}`)}`,
    "  if ($p.ExitCode -ne 0) { Write-Output \"CAMBIO-FALLITO $($p.ExitCode)\"; exit 2 }",
    "  Write-Output 'CAMBIO-PARTITO'",
    "} catch {",
    "  Write-Output \"CONFERMA-NEGATA $($_.Exception.Message)\"",
    "  exit 3",
    "}",
  ].join("\n");
}

export class AmministratoreWindows {
  /**
   * Esegue lo script della conferma da un file provvisorio: codificato nella riga di comando
   * sarebbe troppo lungo per Windows, che ne tiene 32767 caratteri.
   */
  async #conConferma(script: string): Promise<{ codice: number; uscita: string }> {
    const cartella = await mkdtemp(join(tmpdir(), "shinka-amministratore-"));
    const file = join(cartella, "conferma.ps1");
    try {
      // Con il BOM: senza, Windows PowerShell 5.1 legge male le lettere accentate.
      await writeFile(file, `\uFEFF${script}`, "utf8");
      return await (this.#o.esegui ?? programmaVero)(this.#o.powershell, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", file], ATTESA_CONFERMA_MS);
    } finally {
      await rm(cartella, { recursive: true, force: true });
    }
  }

  readonly #o: OpzioniAmministratore;
  #attivo = false;
  #elevato = false;

  constructor(opzioni: OpzioniAmministratore) {
    this.#o = opzioni;
  }

  /** Quello di questa macchina, se il nodo è stato installato con il comando di una riga (ha l'icona); nulla altrove. */
  static diQuestaMacchina(): AmministratoreWindows | undefined {
    const dati = process.env.SHINKA_DATI_NODO;
    const appdata = process.env.APPDATA;
    const nome = process.env.USERNAME;
    if (process.platform !== "win32" || dati === undefined || appdata === undefined || nome === undefined) return undefined;
    const cartella = dirname(dati);
    if (!existsSync(join(cartella, "guardiano", "icona-windows.ps1"))) return undefined;
    return new AmministratoreWindows({
      cartella,
      esecuzioneAutomatica: join(appdata, "Microsoft", "Windows", "Start Menu", "Programs", "Startup"),
      powershell: join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
      utente: process.env.USERDOMAIN === undefined ? nome : `${process.env.USERDOMAIN}\\${nome}`,
    });
  }

  /** Com'è adesso: letto all'avvio con `leggi`, e dopo un cambio. */
  stato(): StatoAmministratore {
    return { attivo: this.#attivo, elevato: this.#elevato };
  }

  /** Vero se il nodo parte come amministratore a ogni accesso: allora il collegamento in Esecuzione automatica non c'è. */
  get attivo(): boolean {
    return this.#attivo;
  }

  /** Guarda se il processo ha i diritti di amministratore e se c'è l'attività che lo fa partire così. */
  async leggi(): Promise<StatoAmministratore> {
    const esegui = this.#o.esegui ?? programmaVero;
    const [gruppi, attivita] = await Promise.all([
      esegui("whoami.exe", ["/groups"], 10_000),
      esegui("schtasks.exe", ["/Query", "/TN", ATTIVITA_AMMINISTRATORE], 10_000),
    ]);
    this.#elevato = gruppi.codice === 0 && integritaAlta(gruppi.uscita);
    this.#attivo = attivita.codice === 0;
    return this.stato();
  }

  /**
   * Accende o spegne la modalità amministratore: sul PC compare la conferma di Windows. Con il sì le
   * attività sono pronte, e tra pochi secondi il nodo riparte nel modo nuovo: `riparte` lo dice.
   */
  async imposta(attivo: boolean): Promise<{ attivo: boolean; riparte: boolean } | { motivo: string }> {
    await this.leggi();
    if (attivo === this.#attivo && attivo === this.#elevato) return { attivo, riparte: false };
    const esegui = this.#o.eseguiPowerShell;
    const script = scriptConConferma(this.#o, scriptDelCambio(this.#o, attivo));
    const esito = esegui !== undefined ? await esegui(script) : await this.#conConferma(script);
    if (/CAMBIO-PARTITO/.test(esito.uscita)) {
      this.#attivo = attivo;
      return { attivo, riparte: true };
    }
    if (/CONFERMA-NEGATA/.test(esito.uscita)) return { motivo: "Sul PC la conferma di Windows è stata rifiutata, o è scaduta: non è cambiato nulla." };
    return { motivo: `Il cambio non è riuscito: ${esito.uscita.slice(0, 500) || `codice ${esito.codice}`}` };
  }
}
