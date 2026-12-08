/**
 * Le skill di Shinka e dei plugin per i motori che leggono le skill da una cartella `.agents/skills`
 * (ADR 0077), come Antigravity CLI: Claude Code le riceve come plugin, gli altri no. Qui nasce una
 * cartella a parte con una copia di ciascuna, che il motore riceve come cartella in più della
 * sessione. È una copia: se il modello la cambia, le skill vere restano come sono, e si cambiano
 * solo con gli strumenti di Shinka. Nulla qui dentro sa quale motore c'è.
 */

import { existsSync } from "node:fs";
import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface CartellaDelleSkill {
  /** La cartella da dare al motore: dentro c'è `.agents/skills`. */
  radice: string;
  /** I nomi delle skill copiate. */
  nomi: string[];
  chiudi(): Promise<void>;
}

/**
 * Copia le skill dei plugin dati, nell'ordine: a parità di nome vale la prima, quindi le skill di
 * Shinka vanno date per prime. Nulla se non ce n'è nessuna.
 */
export async function cartellaDelleSkill(plugin: readonly string[]): Promise<CartellaDelleSkill | undefined> {
  const radice = await mkdtemp(join(tmpdir(), "shinka-skill-"));
  const destinazione = join(radice, ".agents", "skills");
  const nomi: string[] = [];
  for (const cartella of plugin) {
    const skill = join(cartella, "skills");
    let voci: string[];
    try {
      voci = await readdir(skill);
    } catch {
      continue;
    }
    for (const nome of voci.sort()) {
      if (nomi.includes(nome) || !existsSync(join(skill, nome, "SKILL.md"))) continue;
      try {
        await cp(join(skill, nome), join(destinazione, nome), { recursive: true, dereference: true });
        nomi.push(nome);
      } catch {
        // Una skill che non si copia resta fuori: le altre valgono.
      }
    }
  }
  const chiudi = (): Promise<void> => rm(radice, { recursive: true, force: true });
  if (nomi.length === 0) {
    await chiudi();
    return undefined;
  }
  return { radice, nomi, chiudi };
}
