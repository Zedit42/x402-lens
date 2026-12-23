/**
 * The browser entry: read the route, run the evaluator, put markup in the page.
 *
 * Routing is two shapes and no more:
 *
 *   /                  the landing page with the form
 *   /tx/<hash>         one transaction (with `?example=header` for the arranged
 *                      ledger-case receipt, and only at the one hash that
 *                      receipt belongs to)
 *
 * A header value is never put in the URL and never stored. When the form is
 * submitted the hash goes in the address bar and the header is handed straight
 * to the evaluator in memory; a page that is loaded at `/tx/<hash>` has no
 * header unless it is the arranged example. Nothing is written to localStorage
 * or sessionStorage anywhere in this app.
 *
 * The DOM is written through `innerHTML` in exactly one place, with markup the
 * renderer built from escaped parts — the same discipline as the local
 * explorer, and the reason the eslint block bans `innerHTML` everywhere else.
 * The sink is marked below.
 */

import { classifyHashInput } from "./input.js";
import { evaluate } from "./evaluate.js";
import { ARRANGED_HEADER_LINE, X402_SHAPED_HASH } from "./examples.js";
import { renderBadInput, renderHome, renderView } from "./render.js";

/** The element the page is drawn into. */
const ROOT_ID = "app";

/** Reads the route out of `location.pathname` and the query string. */
function route(): { kind: "home" } | { kind: "tx"; hash: string; exampleHeader: boolean } {
  const path = globalThis.location.pathname;
  const params = new URLSearchParams(globalThis.location.search);
  const match = /^\/tx\/([^/]+)\/?$/u.exec(path);
  if (match === null) {
    return { kind: "home" };
  }
  let hash: string;
  try {
    hash = decodeURIComponent(match[1] ?? "");
  } catch {
    hash = match[1] ?? "";
  }
  return { kind: "tx", hash, exampleHeader: params.get("example") === "header" };
}

/** Wires the copy buttons after a draw. */
function wireCopy(): void {
  const doc = globalThis.document;
  for (const button of doc.querySelectorAll("button[data-copy]")) {
    button.addEventListener("click", () => {
      const value = button.getAttribute("data-copy");
      if (value !== null && typeof globalThis.navigator.clipboard !== "undefined") {
        void globalThis.navigator.clipboard.writeText(value);
      }
    });
  }
}

/** Draws markup the renderer built into the root element. */
function draw(markup: string): void {
  const root = globalThis.document.getElementById(ROOT_ID);
  if (root === null) {
    return;
  }
  // The one markup sink in this app. Every value inside `markup` was escaped by
  // the renderer (`escapeHtml`) or is static text; there is no other place in
  // apps/web that assigns markup.
  // eslint-disable-next-line no-restricted-syntax -- the single sink, fed only by escaped render output
  root.innerHTML = markup;
  wireCopy();
}

/** Reads one form field as a string; a file selection counts as empty. */
function field(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
}

/** Runs one transaction page and draws the result. */
async function showTransaction(
  hash: string,
  header: string,
  headerArranged = false,
  exampleParameterIgnored = false,
): Promise<void> {
  const classified = classifyHashInput(hash);
  if (classified.kind !== "hash") {
    draw(renderBadInput(classified));
    return;
  }
  const view = await evaluate({
    hash: classified.hash,
    header,
    headerArranged,
    exampleParameterIgnored,
    fetchImpl: (url, init) => globalThis.fetch(url, init),
  });
  draw(renderView(view));
}

/** Draws the landing page and wires its form. */
function showHome(): void {
  draw(renderHome());
  const form = globalThis.document.querySelector("form[data-form]");
  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new globalThis.FormData(form as HTMLFormElement);
    const hash = field(data, "hash");
    const header = field(data, "header");
    const classified = classifyHashInput(hash);
    if (classified.kind !== "hash") {
      draw(renderBadInput(classified));
      return;
    }
    // The shareable link carries the hash and nothing else: the header value
    // stays in memory for this one evaluation and is never written anywhere.
    globalThis.history.pushState({}, "", `/tx/${classified.hash}`);
    void showTransaction(classified.hash, header);
  });
}

/** Boots the page. */
async function main(): Promise<void> {
  const current = route();
  if (current.kind === "home") {
    showHome();
    return;
  }
  // The arranged receipt belongs to one transaction. Asked for anywhere else,
  // the parameter is dropped and the receipt section is not drawn: a receipt
  // for another transaction says nothing about this one.
  const useExample =
    current.exampleHeader && current.hash.trim().toLowerCase() === X402_SHAPED_HASH;
  await showTransaction(
    current.hash,
    useExample ? ARRANGED_HEADER_LINE : "",
    useExample,
    current.exampleHeader && !useExample,
  );
}

void main();
