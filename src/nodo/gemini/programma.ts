/**
 * Il programma di Antigravity CLI (`agy`), con cui Shinka fa lavorare Gemini con l'abbonamento
 * Google AI (ADR 0075). Non è nelle dipendenze di Shinka: Google lo distribuisce da sé. Shinka lo
 * scarica quando il proprietario collega Gemini in un ambiente, dalla stessa fonte dello script
 * d'installazione di Google, e ne controlla l'impronta SHA-512 prima di usarlo. Gli aggiornamenti da
 * soli del programma sono spenti: la versione cambia quando Shinka lo riscarica.
 */

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/** Da dove Google distribuisce il programma: un manifesto per piattaforma, con indirizzo e impronta. */
const FONTE = "https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests";

/** La variabile che spegne gli aggiornamenti da soli del programma. */
export const SENZA_AGGIORNAMENTI = { AGY_CLI_DISABLE_AUTO_UPDATE: "true" } as const;

const diWindows = process.platform === "win32";
const NOME = diWindows ? "antigravity.exe" : "antigravity";

/** La piattaforma come la chiama il manifesto; nulla dove Google non lo distribuisce. */
export function piattaformaDelManifesto(piattaforma: NodeJS.Platform = process.platform, architettura: string = process.arch): string | undefined {
  const arch = architettura === "x64" ? "amd64" : architettura === "arm64" ? "arm64" : undefined;
  if (arch === undefined) return undefined;
  if (piattaforma === "linux") return `linux_${arch}`;
  if (piattaforma === "win32") return `windows_${arch}`;
  if (piattaforma === "darwin") return `darwin_${arch}`;
  return undefined;
}

/** La cartella in cui Shinka tiene il programma, per l'utente di questa macchina. */
export function cartellaDelProgramma(ambiente: NodeJS.ProcessEnv = process.env): string {
  return ambiente.SHINKA_ANTIGRAVITY_CARTELLA ?? join(homedir(), ".shinka", "antigravity");
}

/** Il programma, se c'è già: quello indicato da SHINKA_ANTIGRAVITY, o quello scaricato da Shinka. */
export function programmaDiGemini(ambiente: NodeJS.ProcessEnv = process.env): string | undefined {
  const indicato = ambiente.SHINKA_ANTIGRAVITY;
  if (indicato !== undefined && indicato !== "") return indicato;
  const percorso = join(cartellaDelProgramma(ambiente), NOME);
  return existsSync(percorso) ? percorso : undefined;
}

export interface Manifesto {
  version: string;
  url: string;
  sha512: string;
}

export function leggiManifesto(valore: unknown): Manifesto | undefined {
  if (typeof valore !== "object" || valore === null) return undefined;
  const { version, url, sha512 } = valore as Record<string, unknown>;
  if (typeof version !== "string" || typeof url !== "string" || typeof sha512 !== "string") return undefined;
  if (!/^https:\/\/storage\.googleapis\.com\//.test(url) || !/^[0-9a-f]{128}$/i.test(sha512)) return undefined;
  return { version, url, sha512: sha512.toLowerCase() };
}

async function scarica(indirizzo: string): Promise<Buffer> {
  const risposta = await fetch(indirizzo, { signal: AbortSignal.timeout(10 * 60_000) });
  if (!risposta.ok) throw new Error(`Google ha risposto ${risposta.status} a ${indirizzo}`);
  return Buffer.from(await risposta.arrayBuffer());
}

function estrai(archivio: string, cartella: string): Promise<void> {
  return new Promise((risolvi, rifiuta) => {
    const processo = spawn("tar", ["-xzf", archivio, "-C", cartella], { stdio: "ignore", windowsHide: true });
    processo.on("error", rifiuta);
    processo.on("close", (codice) => (codice === 0 ? risolvi() : rifiuta(new Error(`tar è uscito con il codice ${codice}`))));
  });
}

/**
 * Scarica il programma, se non c'è già, e restituisce dove sta. L'impronta deve essere quella del
 * manifesto: altrimenti il file non si tiene.
 */
export async function installaAntigravity(ambiente: NodeJS.ProcessEnv = process.env): Promise<string> {
  const presente = programmaDiGemini(ambiente);
  if (presente !== undefined) return presente;
  const piattaforma = piattaformaDelManifesto();
  if (piattaforma === undefined) throw new Error(`Google non distribuisce Antigravity CLI per ${process.platform} ${process.arch}.`);
  const manifesto = leggiManifesto(JSON.parse((await scarica(`${FONTE}/${piattaforma}.json`)).toString("utf8")));
  if (manifesto === undefined) throw new Error("Il manifesto di Antigravity CLI non è come Shinka se lo aspetta.");
  const dati = await scarica(manifesto.url);
  const impronta = createHash("sha512").update(dati).digest("hex");
  if (impronta !== manifesto.sha512) throw new Error("Il programma scaricato non ha l'impronta dichiarata da Google: non lo uso.");
  const cartella = cartellaDelProgramma(ambiente);
  const appoggio = `${cartella}.scarico`;
  await rm(appoggio, { recursive: true, force: true });
  await mkdir(appoggio, { recursive: true });
  try {
    if (manifesto.url.endsWith(".exe")) {
      await writeFile(join(appoggio, NOME), dati);
    } else {
      const archivio = join(appoggio, "pacchetto.tar.gz");
      await writeFile(archivio, dati);
      await estrai(archivio, appoggio);
      await rm(archivio);
      if (!(await readdir(appoggio)).includes(NOME)) throw new Error(`Nel pacchetto di Google non c'è ${NOME}.`);
      await chmod(join(appoggio, NOME), 0o755);
    }
    await writeFile(join(appoggio, "versione.txt"), `${manifesto.version}\n`);
    await rm(cartella, { recursive: true, force: true });
    await mkdir(join(cartella, ".."), { recursive: true });
    await rename(appoggio, cartella);
  } catch (errore) {
    await rm(appoggio, { recursive: true, force: true });
    throw errore;
  }
  return join(cartella, NOME);
}
