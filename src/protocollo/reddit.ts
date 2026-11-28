/** Il link autorizzato per una lettura nel Browser del PC. */
import { createHash } from "node:crypto";
import { conversazioneNelBrowser } from "./browser-del-pc.ts";

const HOST_REDDIT = /^(?:(?:www|old|new|np|m)\.)?reddit\.com$/;
const PERCORSO_THREAD = /^\/(?:r\/[\w]+\/|user\/[\w-]+\/)?comments\/([a-z0-9]+)(?:\/|$)/i;
const PERCORSO_CONDIVISO = /^\/r\/[\w]+\/s\/[a-z0-9]+\/?$/i;
const PREFISSO_LETTURA = conversazioneNelBrowser("reddit~");

export function linkReddit(testo: string): URL | undefined {
  try {
    const url = new URL(testo);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return undefined;
    if (url.hostname === "redd.it" && /^\/[a-z0-9]+\/?$/i.test(url.pathname)) return url;
    if (HOST_REDDIT.test(url.hostname) && (PERCORSO_THREAD.test(url.pathname) || PERCORSO_CONDIVISO.test(url.pathname))) return url;
  } catch {
    // Non è un indirizzo assoluto.
  }
  return undefined;
}

export function improntaLinkReddit(url: URL): string {
  return createHash("sha256").update(url.href).digest("hex");
}

/** Il nodo riconosce il lavoro e il link esatto senza mettere l'indirizzo nell'identificativo. */
export function idLetturaReddit(id: string, url: URL, commenti: boolean): string {
  return `${PREFISSO_LETTURA}${id}~${improntaLinkReddit(url)}~${Number(commenti)}`;
}

export function ambitoLetturaReddit(id: string): { impronta: string; commenti: boolean } | undefined {
  if (!id.startsWith(PREFISSO_LETTURA)) return undefined;
  const ambito = /^[a-f0-9-]+~([a-f0-9]{64})~([01])$/.exec(id.slice(PREFISSO_LETTURA.length));
  return ambito?.[1] === undefined ? undefined : { impronta: ambito[1], commenti: ambito[2] === "1" };
}

/**
 * L'unico codice ammesso nella pagina. Legge il testo dei componenti di Reddit e, su richiesta,
 * può azionare un controllo di espansione riconoscibile dentro la sezione dei commenti.
 */
export function letturaDellaPaginaReddit(url: URL, commenti: boolean, espandi = false): string {
  const thread = PERCORSO_THREAD.exec(url.pathname)?.[1] ??
    (url.hostname === "redd.it" ? url.pathname.split("/")[1] : undefined);
  return `(() => {
    if (location.protocol !== "https:" || location.port || !${HOST_REDDIT}.test(location.hostname)) {
      return { pagina: "fuori da Reddit" };
    }
    const id = ${PERCORSO_THREAD}.exec(location.pathname)?.[1];
    const previsto = ${JSON.stringify(thread?.toLowerCase() ?? null)};
    const testo = (elemento, massimo) => (elemento?.innerText ?? "").trim().slice(0, massimo);
    if (!id || (previsto && id.toLowerCase() !== previsto)) {
      const accesso = /^\\/(?:login|register|captcha|verify)(?:\\/|$)/i.test(location.pathname);
      return { pagina: accesso ? "login o verifica" : "indirizzo diverso dal thread" };
    }
    const corpo = document.querySelector("main, [role=main], #siteTable") ?? document.body;
    const post = document.querySelector("shreddit-post, #siteTable .thing.link");
    const albero = document.querySelector("shreddit-comment-tree, .commentarea");
    const etichetta = /^(?:(?:load|show|view|see)\\s+)?(?:\\d+\\s+)?more (?:replies|comments)(?:\\s*\\(\\d+\\))?$|^(?:mostra|carica|vedi) (?:altr[ei] )?(?:\\d+ )?(?:commenti|risposte)$|^(?:altri commenti|altre risposte)(?:\\s*\\(\\d+\\))?$/i;
    const visibile = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility === "visible";
    const altri = [...(albero?.querySelectorAll("button, .morechildren a.button, a[href*='/comments/']") ?? [])]
      .filter((e) => visibile(e) && etichetta.test((e.innerText || e.getAttribute("aria-label") || "").trim()));
    const controlli = altri.filter((e) => !e.matches(":disabled, [aria-disabled=true]") &&
      !e.closest("form, [contenteditable]") && (e.tagName !== "A" || !e.hasAttribute("href") || e.getAttribute("href") === "#"));
    const modali = [...document.querySelectorAll("dialog[open], [role=dialog][aria-modal=true]")].filter(visibile);
    const verifica = [...document.querySelectorAll("iframe[src*='captcha'], iframe[src*='challenges.cloudflare.com']")].some(visibile);
    if (verifica || modali.length > 0) {
      return { pagina: verifica ? "CAPTCHA o verifica" : "finestra di Reddit", avviso: modali.map((e) => testo(e, 500)).join(" ").slice(0, 1500) };
    }
    if (${commenti && espandi} && post && controlli.length > 0) {
      controlli[0].click();
      return { pagina: "thread", espanso: true };
    }
    const titolo = post ? document.querySelector("h1, #siteTable .title a")?.textContent?.trim() : undefined;
    const testoPost = testo(post, 6001);
    const testoCommenti = ${commenti} ? testo(albero, 12001) : undefined;
    const attesi = Number(post?.getAttribute("comment-count") ?? 0);
    const visibili = ${commenti} ? [...(albero?.querySelectorAll("shreddit-comment, .thing.comment") ?? [])].filter(visibile).length : 0;
    return {
      pagina: post ? "thread" : "contenuto del thread assente", titolo: titolo?.slice(0, 500),
      post: testoPost.slice(0, 6000), commenti: testoCommenti?.slice(0, 12000), avviso: post ? undefined : testo(corpo, 2500),
      espandibili: ${commenti} ? controlli.length : undefined,
      parziale: testoPost.length > 6000 || Boolean(${commenti} && (!albero || altri.length || testoCommenti?.length > 12000 || attesi > visibili)),
    };
  })()`;
}
