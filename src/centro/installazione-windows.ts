/**
 * Shinka intera su un PC Windows (ADR 0070): il centro con la Home, il gateway e il nodo di quel
 * PC, tutti con l'utente di Windows, avviati all'accesso. Lo script `installazione/windows/installa.ps1`
 * prende la copia pubblica con la sua storia e prepara la versione in funzione del centro; poi lancia
 * questo modulo da quella versione, che dispone il resto:
 *
 * - il gateway, alla stessa versione, sotto il suo guardiano;
 * - il nodo, alla stessa versione, già accettato dal centro: nella pagina Ambienti compaiono
 *   l'ambiente del centro e quello del PC, collegato;
 * - le scelte dell'installazione e lo script che avvia gateway e centro.
 *
 * Rilanciato, tiene ciò che c'è: identità, gettone, dati, versioni in funzione.
 *
 * Uso, dalla cartella della versione del centro:
 *   node src/centro/installazione-windows.ts --cartella <cartella> --nome <PC> [--porta 7850] [--ascolto 0.0.0.0]
 *     [--server <indirizzo>] [--originale <url>] [--node <node.exe>]
 */

import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { cp, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { leggiOCreaIdentita } from "../nodo/identita.ts";
import { fileDelNodo } from "./ambiente-nuovo.ts";
import { registraNodoDellaMacchina } from "./ambienti.ts";
import { preparaIdentitaPerINodi } from "./identita-per-i-nodi.ts";
import { pacchettoDelGateway } from "./pacchetto.ts";

/** Le scelte dell'installazione, in `shinka-windows.json` nella sua cartella. */
export interface ScelteWindows {
  /** La porta del centro; il gateway usa la successiva, l'anteprima quella dopo. */
  porta: number;
  /** Su quale indirizzo ascoltano centro e gateway: tutti, o solo questo PC. */
  ascolto: string;
  /** L'indirizzo con cui gli altri dispositivi della rete raggiungono questo PC. */
  server: string;
  /** Il nome dell'ambiente del PC; quello del centro lo porta tra parentesi. */
  nome: string;
  /** La copia pubblica da cui arrivano le versioni nuove (ADR 0059). */
  originale: string;
  /** Il gettone con cui il centro si presenta al gateway. */
  gettone: string;
  /** Il programma di Node con cui partono gateway, centro e nodo. */
  node: string;
}

export const FILE_SCELTE = "shinka-windows.json";
export const ORIGINALE_PREDEFINITO = "https://github.com/DarxKey/Shinka.git";

/** Le cartelle di un'installazione. */
export function cartelleDi(base: string) {
  return {
    centro: join(base, "centro"),
    datiCentro: join(base, "centro", "dati"),
    gateway: join(base, "gateway"),
    nodo: join(base, "nodo"),
    datiNodo: join(base, "nodo", "dati-nodo"),
    progetti: join(base, "Progetti"),
  };
}

/** Una stringa per PowerShell tra apici singoli. */
function tra(testo: string): string {
  return `'${testo.replace(/['‘’‚‛]/g, (apice) => apice + apice)}'`;
}

/**
 * Lo script che avvia gateway e centro, nascosti, con i loro registri, se non sono già accesi.
 * Ciascuno ha solo le sue variabili: il gateway non riceve quelle del centro.
 */
export function scriptDiAvvio(scelte: ScelteWindows): string {
  const pagina = [`http://localhost:${scelte.porta + 1}`, ...(scelte.server === "localhost" ? [] : [`http://${scelte.server}:${scelte.porta + 1}`])].join(",");
  const avvia = (cartella: string, guardiano: string, registro: string, variabili: Record<string, string>): string[] => [
    `$guardiano = Join-Path $base ${tra(`${cartella}\\guardiano\\${guardiano}`)}`,
    "if (@(Get-CimInstance Win32_Process -Filter \"Name = 'node.exe'\" | Where-Object { $_.CommandLine -like \"*$guardiano*\" }).Count -eq 0) {",
    ...Object.entries(variabili).map(([nome, valore]) => `  $env:${nome} = ${valore}`),
    `  Start-Process -FilePath $env:ComSpec -WorkingDirectory (Join-Path $base ${tra(cartella)}) -WindowStyle Hidden -ArgumentList ('/d /c ""' + $node + '" "' + $guardiano + '" >> ${registro} 2>&1"')`,
    ...Object.keys(variabili).map((nome) => `  Remove-Item Env:${nome} -ErrorAction SilentlyContinue`),
    "}",
  ];
  return [
    "# Avvia il gateway e il centro di Shinka, nascosti, se non sono già accesi. Scritto da Shinka (ADR 0070).",
    "$base = Split-Path -Parent $MyInvocation.MyCommand.Path",
    `$node = ${tra(scelte.node)}`,
    `$gettone = (Get-Content -LiteralPath (Join-Path $base ${tra("gateway\\dati\\gettone.txt")}) -Raw).Trim()`,
    ...avvia("gateway", "avvio-gateway.ts", "gateway.log", {
      SHINKA_INSTALLATA: `(Join-Path $base ${tra("gateway\\shinka")})`,
      SHINKA_GATEWAY_DATI: `(Join-Path $base ${tra("gateway\\dati")})`,
      SHINKA_GATEWAY_PORTA: tra(String(scelte.porta + 1)),
      SHINKA_GATEWAY_INDIRIZZO: tra(scelte.ascolto),
      SHINKA_GATEWAY_PAGINA: tra(pagina),
    }),
    ...avvia("centro", "avvio.ts", "centro.log", {
      SHINKA_INSTALLATA: `(Join-Path $base ${tra("centro\\shinka")})`,
      SHINKA_DATI: `(Join-Path $base ${tra("centro\\dati")})`,
      SHINKA_PROGETTI: `(Join-Path $base ${tra("centro\\progetti")})`,
      SHINKA_REPOSITORY: `(Join-Path $base ${tra("centro\\repository.git")})`,
      SHINKA_ORIGINALE: tra(scelte.originale),
      SHINKA_INDIRIZZO: tra(scelte.ascolto),
      SHINKA_PORTA: tra(String(scelte.porta)),
      SHINKA_PORTA_ANTEPRIMA: tra(String(scelte.porta + 2)),
      SHINKA_GATEWAY: tra(`http://127.0.0.1:${scelte.porta + 1}`),
      SHINKA_GATEWAY_GETTONE: "$gettone",
      SHINKA_GATEWAY_PAGINA: tra(pagina.split(",").at(-1) ?? pagina),
      SHINKA_AMBIENTE_NOME: tra(`${scelte.nome} (Home)`),
      SHINKA_AMBIENTE_DESCRIZIONE: tra("Dove gira la Home di Shinka"),
    }),
  ].join("\r\n");
}

/** Lo script che avvia il nodo, come lo scrive il comando di una riga (`prepara-ambiente.ps1`). */
export function scriptDelNodo(node: string): string {
  return [
    "# Avvia il guardiano del nodo di Shinka, nascosto, con il registro in nodo.log. Scritto da Shinka.",
    "$cartella = Split-Path -Parent $MyInvocation.MyCommand.Path",
    "$env:SHINKA_INSTALLATA = Join-Path $cartella 'shinka'",
    "$env:SHINKA_DATI_NODO = Join-Path $cartella 'dati-nodo'",
    "$guardiano = Join-Path $cartella 'guardiano\\avvio-nodo.ts'",
    `Start-Process -FilePath $env:ComSpec -WorkingDirectory $cartella -WindowStyle Hidden -ArgumentList ('/d /c ""' + ${tra(node)} + '" "' + $guardiano + '" >> nodo.log 2>&1"')`,
  ].join("\r\n");
}

/** Le scelte che ci sono, con quelle date adesso sopra; il gettone resta quello di prima. */
export function scelteNuove(base: string, date: Partial<Omit<ScelteWindows, "gettone">>, nome: string, node: string): ScelteWindows {
  let prima: Partial<ScelteWindows> = {};
  try {
    prima = JSON.parse(readFileSync(join(base, FILE_SCELTE), "utf8")) as Partial<ScelteWindows>;
  } catch {
    // Prima installazione.
  }
  return {
    porta: date.porta ?? prima.porta ?? 7850,
    ascolto: date.ascolto ?? prima.ascolto ?? "0.0.0.0",
    server: date.server ?? prima.server ?? "localhost",
    nome: date.nome ?? prima.nome ?? nome,
    originale: date.originale ?? prima.originale ?? ORIGINALE_PREDEFINITO,
    gettone: typeof prima.gettone === "string" && prima.gettone.length >= 32 ? prima.gettone : randomBytes(32).toString("base64url"),
    node: date.node ?? prima.node ?? node,
  };
}

/** Scrive dei file in una cartella nuova accanto, e la mette al posto di quella che c'era. */
async function scriviCartella(destinazione: string, file: { percorso: string; dati: Buffer }[]): Promise<void> {
  const prima = `${destinazione}.prima`;
  await rm(prima, { recursive: true, force: true });
  for (const uno of file) {
    const percorso = join(prima, uno.percorso);
    await mkdir(dirname(percorso), { recursive: true });
    await writeFile(percorso, uno.dati);
  }
  await rm(destinazione, { recursive: true, force: true });
  await rename(prima, destinazione);
}

export interface EsitoDisposizione {
  scelte: ScelteWindows;
  /** Le cartelle in cui vanno installate le dipendenze, con le opzioni di npm. */
  dipendenze: { cartella: string; argomenti: string[] }[];
  idNodo: string;
}

/**
 * Dispone gateway e nodo dalla versione `installata` del centro, accoglie il nodo e scrive le scelte
 * e gli script. Lancia se la cartella ha già un nodo collegato a un'altra Shinka.
 */
export async function disponi(base: string, installata: string, date: Partial<Omit<ScelteWindows, "gettone">>, nomeDelPc: string, node: string, ora: number = Date.now()): Promise<EsitoDisposizione> {
  const cartelle = cartelleDi(base);
  const scelte = scelteNuove(base, date, nomeDelPc, node);
  const indirizzoDelCentro = `http://127.0.0.1:${scelte.porta}`;
  const fileNodo = join(cartelle.datiNodo, "nodo.json");
  let nodoPrima: Record<string, unknown> = {};
  if (existsSync(fileNodo)) {
    nodoPrima = JSON.parse(readFileSync(fileNodo, "utf8")) as Record<string, unknown>;
    if (typeof nodoPrima.centro === "string" && nodoPrima.centro !== indirizzoDelCentro) {
      throw new Error(`in ${cartelle.nodo} c'è già un nodo collegato a un'altra Shinka (${nodoPrima.centro}): scegli un'altra cartella.`);
    }
  }
  await mkdir(base, { recursive: true });
  const dipendenze: EsitoDisposizione["dipendenze"] = [];

  // Il gateway, alla versione del centro, con il suo guardiano e il gettone.
  if (!existsSync(join(cartelle.gateway, "shinka", "versione.json"))) {
    const file = await pacchettoDelGateway(installata);
    await scriviCartella(join(cartelle.gateway, "shinka"), file.map((uno) => ({ percorso: uno.percorso, dati: Buffer.from(uno.dati, "base64") })));
    dipendenze.push({ cartella: join(cartelle.gateway, "shinka"), argomenti: ["ci", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"] });
  }
  if (!existsSync(join(cartelle.gateway, "guardiano", "avvio-gateway.ts"))) {
    await rm(join(cartelle.gateway, "guardiano"), { recursive: true, force: true });
    await cp(join(installata, "src", "guardiano"), join(cartelle.gateway, "guardiano"), { recursive: true, filter: (percorso) => !percorso.endsWith(".test.ts") });
  }
  await mkdir(join(cartelle.gateway, "dati"), { recursive: true });
  const fileGettone = join(cartelle.gateway, "dati", "gettone.txt");
  if (!existsSync(fileGettone)) await writeFile(fileGettone, `${scelte.gettone}\n`, { mode: 0o600 });
  else scelte.gettone = readFileSync(fileGettone, "utf8").trim();

  // Il nodo, alla versione del centro, come lo dispone il comando di una riga.
  if (!existsSync(join(cartelle.nodo, "shinka", "versione.json"))) {
    const voci = await fileDelNodo(installata);
    const guardiano = voci.filter((voce) => voce.percorso.startsWith("guardiano/")).map((voce) => ({ percorso: voce.percorso.slice("guardiano/".length), dati: voce.dati }));
    const codice = voci.filter((voce) => voce.percorso.startsWith("shinka/")).map((voce) => ({ percorso: voce.percorso.slice("shinka/".length), dati: voce.dati }));
    await mkdir(cartelle.nodo, { recursive: true });
    await scriviCartella(join(cartelle.nodo, "guardiano"), guardiano);
    await scriviCartella(join(cartelle.nodo, "shinka"), codice);
    dipendenze.push({ cartella: join(cartelle.nodo, "shinka"), argomenti: ["ci", "--omit=dev", "--no-audit", "--no-fund"] });
  }
  await writeFile(join(cartelle.nodo, "avvia-nodo.ps1"), `﻿${scriptDelNodo(scelte.node)}\r\n`);

  // Il nodo riconosce il centro dal suo certificato, e il centro lo conosce già.
  const perINodi = preparaIdentitaPerINodi(join(cartelle.datiCentro, "collegamento-nodi"));
  const identita = await leggiOCreaIdentita(join(cartelle.datiNodo, "identita.json"));
  const nodo = {
    ...nodoPrima,
    centro: indirizzoDelCentro,
    nome: scelte.nome,
    descrizione: typeof nodoPrima.descrizione === "string" ? nodoPrima.descrizione : "Questo PC Windows",
    progetti: typeof nodoPrima.progetti === "string" ? nodoPrima.progetti : cartelle.progetti,
    improntaDelCentro: perINodi.impronta,
  };
  await mkdir(cartelle.datiNodo, { recursive: true });
  await writeFile(fileNodo, JSON.stringify(nodo, null, 2));
  await mkdir(cartelle.progetti, { recursive: true });
  await registraNodoDellaMacchina(
    join(cartelle.datiCentro, "ambienti.json"),
    { idNodo: identita.idNodo, segreto: identita.segreto, nome: scelte.nome, descrizione: nodo.descrizione, sistema: "Windows", radiceProgetti: nodo.progetti, indirizzoDelCentro },
    ora,
  );

  await writeFile(join(base, FILE_SCELTE), JSON.stringify(scelte, null, 2), { mode: 0o600 });
  await writeFile(join(base, "avvia-shinka.ps1"), `﻿${scriptDiAvvio(scelte)}\r\n`);
  return { scelte, dipendenze, idNodo: identita.idNodo };
}

// Lanciato da installa.ps1: dispone e dice in JSON che cosa resta da fare.
if (process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const { values } = parseArgs({
    options: {
      cartella: { type: "string" },
      nome: { type: "string" },
      porta: { type: "string" },
      ascolto: { type: "string" },
      server: { type: "string" },
      originale: { type: "string" },
      node: { type: "string" },
    },
  });
  if (values.cartella === undefined) {
    console.error("Manca --cartella.");
    process.exit(2);
  }
  const porta = values.porta === undefined ? undefined : Number(values.porta);
  if (porta !== undefined && (!Number.isInteger(porta) || porta < 1024 || porta > 65533)) {
    console.error(`--porta non va: ${values.porta}`);
    process.exit(2);
  }
  try {
    const esito = await disponi(
      resolve(values.cartella),
      process.cwd(),
      {
        ...(porta === undefined ? {} : { porta }),
        ...(values.ascolto === undefined ? {} : { ascolto: values.ascolto }),
        ...(values.server === undefined ? {} : { server: values.server }),
        ...(values.originale === undefined ? {} : { originale: values.originale }),
        ...(values.nome === undefined ? {} : { nome: values.nome }),
      },
      values.nome ?? process.env.COMPUTERNAME ?? "PC",
      values.node ?? process.execPath,
    );
    const { gettone: _gettone, ...daDire } = esito.scelte;
    console.log(JSON.stringify({ scelte: daDire, dipendenze: esito.dipendenze, idNodo: esito.idNodo }));
  } catch (errore) {
    console.error(`Shinka non si installa: ${errore instanceof Error ? errore.message : String(errore)}`);
    process.exit(1);
  }
}
