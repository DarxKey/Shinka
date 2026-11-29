/**
 * Il lettore di Reddit (ADR 0069): un Chrome a parte su questo PC, con un profilo suo in cui il
 * proprietario è entrato in Reddit una volta. Il nodo lo avvia solo quando serve, ridotto a icona,
 * lo guida con Playwright dalla porta di debug (solo su 127.0.0.1), legge il thread in una scheda
 * che poi chiude, e dopo qualche minuto senza letture chiude Chrome. La sessione resta nel profilo.
 *
 * Se Reddit chiede di entrare o una verifica, la finestra si mostra e il lettore si ferma: tocca al
 * proprietario. Il Chrome di tutti i giorni del proprietario e il suo profilo non si toccano.
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { linkReddit, suReddit, type CommentoReddit, type EsitoLetturaReddit } from "../protocollo/reddit.ts";

/** La porta di debug del Chrome a parte. */
export const PORTA_DEL_LETTORE = 9333;
/** Dopo quanto tempo senza letture Chrome si chiude. */
const CHIUSURA_MS = 5 * 60_000;
/** Quanto si aspetta che Chrome apra la porta. */
const AVVIO_MS = 20_000;
/** Quante volte, al massimo, si aprono altre risposte. */
const GIRI_DI_ESPANSIONE = 12;

export interface OpzioniLettoreReddit {
  /** Il programma di Chrome. */
  eseguibile: string;
  /** La cartella del profilo a parte. */
  profilo: string;
  porta?: number;
  /** Altri argomenti per Chrome: nelle prove, per farlo partire senza finestra. */
  argomentiInPiu?: string[];
  /** Quali link si leggono e dove la pagina può stare: Reddit; nelle prove, pagine locali. */
  link?: (testo: string) => URL | undefined;
  sulSito?: (indirizzo: string) => boolean;
  chiusuraMs?: number;
}

/** Ciò che la pagina dice di sé: il thread, oppure perché non c'è. */
type LettoNellaPagina =
  | { tipo: "verifica"; testo: string }
  | { tipo: "assente"; testo: string }
  | {
      tipo: "thread";
      titolo: string;
      comunita?: string;
      autore?: string;
      punti?: number;
      numeroCommenti?: number;
      corpo: string;
      commenti: CommentoReddit[];
    };

export class LettoreReddit {
  readonly #o: OpzioniLettoreReddit;
  readonly #porta: number;
  #coda: Promise<unknown> = Promise.resolve();
  #chiusura: NodeJS.Timeout | undefined;
  /** Vero mentre la finestra aspetta il proprietario: allora non si chiude. */
  #aspettaIlProprietario = false;

  constructor(opzioni: OpzioniLettoreReddit) {
    this.#o = opzioni;
    this.#porta = opzioni.porta ?? PORTA_DEL_LETTORE;
  }

  /** Quello di questa macchina: su Windows, se c'è Chrome. */
  static diQuestaMacchina(): LettoreReddit | undefined {
    if (process.platform !== "win32") return undefined;
    const locale = process.env.LOCALAPPDATA;
    if (locale === undefined) return undefined;
    const eseguibile = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], locale]
      .filter((cartella): cartella is string => cartella !== undefined)
      .map((cartella) => join(cartella, "Google", "Chrome", "Application", "chrome.exe"))
      .find((percorso) => existsSync(percorso));
    return eseguibile === undefined ? undefined : new LettoreReddit({ eseguibile, profilo: join(locale, "Shinka", "chrome-reddit") });
  }

  /** Vero se il profilo a parte c'è già: cioè se qui il proprietario ha già usato il lettore. */
  get preparato(): boolean {
    return existsSync(this.#o.profilo);
  }

  /** Legge un thread; una lettura per volta. Non lancia: l'esito dice com'è andata. */
  leggi(indirizzo: string, commenti: boolean): Promise<EsitoLetturaReddit> {
    const lettura = this.#coda.then(() => this.#leggi(indirizzo, commenti));
    this.#coda = lettura.catch(() => undefined);
    return lettura;
  }

  /** Chiude Chrome, se è aperto: allo spegnimento del nodo, e dopo qualche minuto senza letture. */
  async chiudi(): Promise<void> {
    clearTimeout(this.#chiusura);
    if (!(await this.#acceso())) return;
    try {
      const browser = await chromium.connectOverCDP(`http://127.0.0.1:${this.#porta}`);
      const sessione = await browser.newBrowserCDPSession();
      await sessione.send("Browser.close").catch(() => undefined);
      await browser.close().catch(() => undefined);
    } catch {
      // Già chiuso.
    }
    // Finché la porta risponde Chrome si sta ancora chiudendo: la lettura dopo non deve trovarlo a metà.
    const fine = Date.now() + 10_000;
    while ((await this.#acceso()) && Date.now() < fine) await new Promise((fatto) => setTimeout(fatto, 200));
  }

  async #leggi(indirizzo: string, commenti: boolean): Promise<EsitoLetturaReddit> {
    const link = (this.#o.link ?? linkReddit)(indirizzo);
    if (link === undefined) return { esito: "guasto", motivo: "Il link non è quello di un thread Reddit." };
    clearTimeout(this.#chiusura);
    let browser: Browser;
    try {
      browser = await this.#collega();
    } catch (errore) {
      return { esito: "guasto", motivo: `Il Chrome di Shinka non è partito: ${errore instanceof Error ? errore.message : String(errore)}` };
    }
    let pagina: Page | undefined;
    let tieniLaPagina = false;
    try {
      const contesto = browser.contexts()[0];
      if (contesto === undefined) return { esito: "guasto", motivo: "Il Chrome di Shinka non ha un profilo aperto." };
      pagina = await contesto.newPage();
      if (!this.#aspettaIlProprietario) await finestra(pagina, "minimized");
      await pagina.goto(link.href, { waitUntil: "domcontentloaded", timeout: 45_000 });
      await pagina.waitForSelector("shreddit-post, iframe[src*='captcha'], main, h1", { timeout: 15_000 }).catch(() => undefined);
      await pagina.waitForTimeout(1_500);
      if (!(this.#o.sulSito ?? suReddit)(pagina.url())) return { esito: "non-accessibile", motivo: `Il link porta fuori da Reddit (${new URL(pagina.url()).hostname}): non lo seguo.` };
      if (commenti) await apriLeRisposte(pagina);
      const letto = await pagina.evaluate(leggiLaPagina);
      if (letto.tipo === "verifica") {
        // Tocca al proprietario: la finestra si mostra, con la pagina, e resta aperta.
        tieniLaPagina = true;
        this.#aspettaIlProprietario = true;
        await finestra(pagina, "normal");
        await pagina.bringToFront().catch(() => undefined);
        return { esito: "serve-il-proprietario", motivo: `Reddit chiede di entrare o una verifica («${letto.testo}»). La finestra del Chrome di Shinka è aperta su questo PC: entra o risolvi la verifica lì, poi riprova.` };
      }
      this.#aspettaIlProprietario = false;
      if (letto.tipo === "assente") return { esito: "non-accessibile", motivo: `Reddit non mostra il thread: «${letto.testo}».` };
      const { tipo: _tipo, ...thread } = letto;
      return {
        esito: "letto",
        url: pagina.url(),
        ...thread,
        commenti: commenti ? thread.commenti : [],
        parziale: commenti && thread.numeroCommenti !== undefined && thread.commenti.length < thread.numeroCommenti,
      };
    } catch (errore) {
      return { esito: "guasto", motivo: `La pagina non si è letta: ${errore instanceof Error ? errore.message.split("\n")[0] : String(errore)}` };
    } finally {
      if (!tieniLaPagina) await pagina?.close().catch(() => undefined);
      // Stacca soltanto: Chrome resta acceso per la prossima lettura, e si chiude dopo un po'.
      await browser.close().catch(() => undefined);
      if (!this.#aspettaIlProprietario) {
        this.#chiusura = setTimeout(() => void this.chiudi(), this.#o.chiusuraMs ?? CHIUSURA_MS);
        this.#chiusura.unref();
      }
    }
  }

  async #acceso(): Promise<boolean> {
    try {
      const risposta = await fetch(`http://127.0.0.1:${this.#porta}/json/version`, { signal: AbortSignal.timeout(1_500) });
      return risposta.ok;
    } catch {
      return false;
    }
  }

  /** Si collega al Chrome a parte, avviandolo ridotto a icona se non è acceso. */
  async #collega(): Promise<Browser> {
    if (!(await this.#acceso())) {
      await mkdir(this.#o.profilo, { recursive: true });
      const chrome = spawn(
        this.#o.eseguibile,
        [
          `--user-data-dir=${this.#o.profilo}`,
          `--remote-debugging-port=${this.#porta}`,
          "--remote-debugging-address=127.0.0.1",
          "--no-first-run",
          "--no-default-browser-check",
          "--start-minimized",
          ...(this.#o.argomentiInPiu ?? []),
          "about:blank",
        ],
        { detached: true, stdio: "ignore" },
      );
      chrome.on("error", () => undefined);
      chrome.unref();
      const fine = Date.now() + AVVIO_MS;
      while (!(await this.#acceso())) {
        if (Date.now() > fine) throw new Error("la porta di debug non risponde");
        await new Promise((fatto) => setTimeout(fatto, 300));
      }
    }
    return await chromium.connectOverCDP(`http://127.0.0.1:${this.#porta}`);
  }
}

/** Riduce a icona o mostra la finestra della pagina. Dove non c'è una finestra (senza schermo), niente. */
async function finestra(pagina: Page, stato: "minimized" | "normal"): Promise<void> {
  try {
    const sessione = await pagina.context().newCDPSession(pagina);
    const { windowId } = (await sessione.send("Browser.getWindowForTarget")) as { windowId: number };
    await sessione.send("Browser.setWindowBounds", { windowId, bounds: { windowState: stato } });
    await sessione.detach();
  } catch {
    // Senza finestra si legge lo stesso.
  }
}

/** Apre le risposte nascoste, un giro alla volta, finché ce ne sono e il numero dei commenti cresce. */
async function apriLeRisposte(pagina: Page): Promise<void> {
  for (let giro = 0; giro < GIRI_DI_ESPANSIONE; giro++) {
    const prima = await pagina.locator("shreddit-comment").count();
    const cliccati = await pagina.evaluate(() => {
      const voce = /^(?:\d+\s+)?more repl(?:y|ies)$|^view more comments$|^(?:load|show|see) more comments$|^(?:\d+\s+)?altr[ei] rispost[ae]$|^altri commenti$/i;
      const controlli = [...document.querySelectorAll("shreddit-comment-tree button, shreddit-comment button, faceplate-partial button")].filter((elemento) => {
        const testo = (elemento.textContent ?? "").replace(/\s+/g, " ").trim();
        return voce.test(testo) && elemento.getClientRects().length > 0 && !(elemento as HTMLButtonElement).disabled;
      });
      for (const controllo of controlli.slice(0, 10)) (controllo as HTMLElement).click();
      return controlli.length;
    });
    if (cliccati === 0) return;
    await pagina.waitForTimeout(2_000);
    if ((await pagina.locator("shreddit-comment").count()) <= prima) return;
  }
}

/** Ciò che si legge nella pagina: gira dentro Chrome. */
function leggiLaPagina(): LettoNellaPagina {
  const testo = (elemento: Element | null | undefined, massimo: number): string => ((elemento as HTMLElement | null | undefined)?.innerText ?? "").trim().slice(0, massimo);
  const numero = (valore: string | null | undefined): number | undefined => {
    const letto = Number(valore);
    return valore === null || valore === undefined || valore === "" || !Number.isFinite(letto) ? undefined : letto;
  };
  const post = document.querySelector("shreddit-post");
  if (post === null) {
    const verifica =
      /prove your humanity|verify|captcha/i.test(document.title) ||
      /^\/(?:login|register|account\/login)/.test(location.pathname) ||
      document.querySelector("iframe[src*='captcha'], iframe[src*='challenges.cloudflare.com']") !== null;
    if (verifica) return { tipo: "verifica", testo: document.title.slice(0, 200) || "accesso" };
    const titolo = testo(document.querySelector("main h1, h1, h2"), 300) || document.title.slice(0, 300);
    return { tipo: "assente", testo: titolo || "pagina vuota" };
  }
  const commenti = [...document.querySelectorAll("shreddit-comment")].slice(0, 1000).map((commento) => {
    const punti = numero(commento.getAttribute("score"));
    return {
      autore: commento.getAttribute("author") ?? "?",
      livello: numero(commento.getAttribute("depth")) ?? 0,
      // Il testo di questo commento, non quello delle risposte annidate dentro di lui.
      testo: testo([...commento.querySelectorAll("[slot=comment]")].find((parte) => parte.closest("shreddit-comment") === commento), 5_000) || "(senza testo: rimosso o immagine)",
      ...(punti === undefined ? {} : { punti }),
    };
  });
  const corpo = testo(post.querySelector("[slot=text-body]"), 30_000);
  const collegamento = post.getAttribute("content-href");
  const comunita = /^\/r\/(\w+)\//.exec(location.pathname)?.[1] ?? post.getAttribute("subreddit-name") ?? undefined;
  const autore = post.getAttribute("author") ?? undefined;
  const punti = numero(post.getAttribute("score"));
  const numeroCommenti = numero(post.getAttribute("comment-count"));
  return {
    tipo: "thread",
    titolo: post.getAttribute("post-title") ?? document.title,
    corpo: corpo || (collegamento !== null && collegamento !== location.href ? `Link: ${collegamento}` : ""),
    commenti,
    ...(comunita === undefined ? {} : { comunita }),
    ...(autore === undefined ? {} : { autore }),
    ...(punti === undefined ? {} : { punti }),
    ...(numeroCommenti === undefined ? {} : { numeroCommenti }),
  };
}
