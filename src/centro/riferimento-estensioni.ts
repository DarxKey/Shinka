/**
 * Il riferimento per chi scrive un'estensione dell'interfaccia (ADR 0057): è il file
 * docs/estensioni-interfaccia.md, che la Home legge con uno strumento prima di scriverne una.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { leggiRichiestaInterfaccia, type RichiestaInterfaccia } from "../protocollo/interfaccia.ts";

const FILE = join(import.meta.dirname, "..", "..", "docs", "estensioni-interfaccia.md");

export function riferimentoEstensioniInterfaccia(): string {
  let testo: string;
  try {
    testo = readFileSync(FILE, "utf8");
  } catch {
    return "Il riferimento delle estensioni dell'interfaccia non si trova in questa installazione (docs/estensioni-interfaccia.md).";
  }
  const pronte = estensioniPronte();
  if (pronte.length === 0) return testo;
  return `${testo}\n\n## Estensioni pronte\n\nCi sono già scritte e provate, nella cartella docs/estensioni-pronte: si propongono con proponi_estensione_pronta e il loro nome, senza riscriverle.\n\n${pronte.map((una) => `- **${una.nome}**: ${una.descrizione}`).join("\n")}\n`;
}

/** Dove stanno le estensioni dell'interfaccia già scritte e provate (ADR 0079): una cartella ciascuna. */
const PRONTE = join(import.meta.dirname, "..", "..", "docs", "estensioni-pronte");

/** Le estensioni pronte, con nome e descrizione. */
export function estensioniPronte(cartella: string = PRONTE): { nome: string; descrizione: string }[] {
  if (!existsSync(cartella)) return [];
  return readdirSync(cartella, { withFileTypes: true })
    .filter((voce) => voce.isDirectory())
    .flatMap((voce) => {
      const letta = estensionePronta(voce.name, cartella);
      return "motivo" in letta ? [] : [{ nome: letta.nome, descrizione: letta.descrizione }];
    });
}

/**
 * Un'estensione pronta, letta dalla sua cartella: `estensione.json` con le pagine che indicano il
 * loro `file` HTML accanto. Controllata come ogni proposta.
 */
export function estensionePronta(nome: string, cartella: string = PRONTE): RichiestaInterfaccia | { motivo: string } {
  if (!/^[a-z0-9-]{1,40}$/.test(nome)) return { motivo: `"${nome}" non è il nome di un'estensione pronta.` };
  const dove = join(cartella, nome);
  let scritta: Record<string, unknown>;
  try {
    scritta = JSON.parse(readFileSync(join(dove, "estensione.json"), "utf8")) as Record<string, unknown>;
  } catch {
    return { motivo: `Non c'è un'estensione pronta "${nome}".` };
  }
  const pagine = (Array.isArray(scritta.pagine) ? scritta.pagine : []).map((pagina: unknown) => {
    const { file, ...resto } = pagina as Record<string, unknown>;
    if (typeof file !== "string" || !/^[a-z0-9-]+\.html$/.test(file)) return resto;
    return { ...resto, html: readFileSync(join(dove, file), "utf8") };
  });
  return leggiRichiestaInterfaccia({ ...scritta, pagine });
}
