/**
 * The page, as strings, escaped at the point of use.
 *
 * Same rules as the local explorer: no framework, no template engine, no
 * `innerHTML` outside the one sink in `app.ts`, no numeric conversion of an
 * amount. Every value that came from Horizon, from the user's paste or from a
 * diagnosis goes through `escapeHtml` before it reaches the markup, and the only
 * dynamic attributes are an href built from a hash already validated as 64 hex
 * characters and a data-copy built from an address the decoder produced.
 *
 * The functions here return FRAGMENTS, not documents. The one document shell
 * lives in `documentShell` and is used by the build, so the CSP meta tag is in
 * `<head>` where a browser honours it: markup inserted into `#app` at runtime
 * cannot carry a policy.
 *
 * The six-stage pipeline is the shared one from `@x402-lens/ui`: the same
 * stylesheet, the same wording for an outcome and for `retryable`, the same
 * verbatim condition block. What differs from the local explorer is which
 * stages can be shown at all — see `ledgerPipelineFor`.
 */

import {
  badge,
  conditionBlock,
  escapeHtml,
  formatStroops,
  ledgerPipelineFor,
  outcomeKind,
  outcomeLabel,
  pageShell,
  retryableLabel,
  stageStatusLabel,
} from "@x402-lens/ui";

import type { TransactionView, View } from "./evaluate.js";
import { knownAsset } from "./assets.js";
import { EXAMPLES } from "./examples.js";
import { SEED_REFUSAL, SIGNED_PAYLOAD_REFUSAL, type HashInput } from "./input.js";

/**
 * The content security policy: this page talks to two origins and nothing else.
 *
 * `script-src 'self'` and not `'unsafe-inline'`: the bundle is a file next to the
 * page, and an inline-script allowance would be an injection surface for no
 * gain. The stylesheet is inline, so `style-src` keeps `'unsafe-inline'` and
 * nothing else does — no `default-src` fallback, no `img-src` allowance, no
 * third-party font or analytics origin.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  "script-src 'self'",
  "connect-src https://horizon-testnet.stellar.org https://horizon.stellar.org",
  "img-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

/** The extra styles the public page needs on top of the shared sheet. */
const WEB_STYLES = `
.hero { max-width: 980px; margin: 0 auto; }
.warn-big { border: 2px solid #d29922; background: #2b2410; color: #f0c674;
  padding: 16px 20px; margin: 16px 0; border-radius: 8px; font-size: 20px; font-weight: 700; }
.warn-big span { display: block; font-size: 13px; font-weight: 400; color: #d0b877; margin-top: 6px; }
.bad { border-left: 3px solid #8b2c30; background: #2d1417; padding: 8px 12px; margin: 12px 0; }
.example-strip { border: 1px solid #1f6feb; background: #0d1b2d; color: #79c0ff; padding: 10px 14px;
  margin: 16px 0 8px; border-radius: 6px; font-size: 14px; }
.kv dd .note { display: block; margin: 2px 0 0; }
.hero a, .hero code { overflow-wrap: anywhere; }
.addr { font-family: inherit; overflow-wrap: anywhere; }
.copy { background: #161b22; color: #8b949e; border: 1px solid #30363d; border-radius: 4px;
  font: inherit; font-size: 11px; padding: 1px 6px; cursor: pointer; }
form { margin: 16px 0; }
label { display: block; color: #8b949e; font-size: 12px; text-transform: uppercase;
  letter-spacing: .04em; margin: 12px 0 4px; }
input[type=text], textarea { width: 100%; background: #0d1117; color: #e6edf3;
  border: 1px solid #30363d; border-radius: 6px; padding: 8px 10px; font: inherit; }
textarea { min-height: 68px; resize: vertical; }
button.go { margin-top: 12px; background: #238636; color: #fff; border: 0; border-radius: 6px;
  padding: 8px 16px; font: inherit; cursor: pointer; }
.examples a { display: inline-block; margin: 4px 12px 4px 0; }
.tag { display: inline-block; font-size: 11px; padding: 1px 6px; border-radius: 4px;
  border: 1px solid #30363d; color: #8b949e; margin-left: 6px; }
@media (max-width: 640px) {
  body { padding: 16px; font-size: 13px; }
  .kv { grid-template-columns: 1fr; gap: 0 0; }
  .kv dt { margin-top: 8px; }
  .warn-big { font-size: 16px; }
  table { display: block; overflow-x: auto; }
}
`;

/**
 * The one document shell: title, CSP meta tag, stylesheet, and the root element
 * the app draws into.
 *
 * @param title - Document title, escaped.
 * @returns A complete document. Built once, by the build, into `index.html`.
 */
export function documentShell(title: string): string {
  const body = `<div id="app"></div>
<script type="module" src="/bundle.js"></script>`;
  const shell = pageShell(title, body, metaHead());
  return shell.replace("</style>", `${WEB_STYLES}\n</style>`);
}

/** The CSP meta tag and the rest of the head the page needs. */
function metaHead(): string {
  return `\n<meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}">\n<meta name="referrer" content="no-referrer">`;
}

/** A shortened address: first six and last six characters, the whole in the title. */
function short(value: string): string {
  if (value.length <= 16) {
    return value;
  }
  return `${value.slice(0, 6)}…${value.slice(-6)}`;
}

/** The stellar.expert origin for a network. */
function explorerBase(network: string): string {
  return network === "stellar:pubnet"
    ? "https://stellar.expert/explorer/public"
    : "https://stellar.expert/explorer/testnet";
}

/** An address as a link to stellar.expert, shortened, with a copy button. */
function addressLink(address: string, explorerBaseUrl: string): string {
  const escaped = escapeHtml(address);
  // Accounts and contracts both open on stellar.expert's own address pages; the
  // account path is the one that works for a `G…`, and a contract for a `C…`.
  const kind = address.startsWith("C") ? "contract" : "account";
  const href = escapeHtml(`${explorerBaseUrl}/${kind}/${address}`);
  return `<span class="addr" title="${escaped}"><a href="${href}" rel="noreferrer noopener">${escapeHtml(short(address))}</a> <button class="copy" type="button" data-copy="${escaped}">copy</button></span>`;
}

/** One key/value row, both sides escaped. */
function kv(key: string, value: string): string {
  return `<dt>${escapeHtml(key)}</dt><dd>${escapeHtml(value)}</dd>`;
}

/** The form, with the two boxes and the example links. */
function form(hash: string, header: string): string {
  return `<form method="get" action="/" data-form>
<label for="hash">Stellar transaction hash</label>
<input id="hash" name="hash" type="text" inputmode="latin" autocomplete="off" spellcheck="false"
  placeholder="64 hex characters" value="${escapeHtml(hash)}">
<label for="header">PAYMENT-RESPONSE header value (optional, base64 JSON)</label>
<textarea id="header" name="header" autocomplete="off" spellcheck="false"
  placeholder="eyJzdWNjZXNzIjp0cnVlLC4uLn0=">${escapeHtml(header)}</textarea>
<button class="go" type="submit">Look up</button>
</form>
<p class="note">The header value stays in this browser: it is never put in the URL, never stored
in localStorage, and never sent anywhere but here.</p>
<hr>`;
}

/** The intro: what this is, what it is not, and where the source lives. */
function intro(): string {
  return `<p class="sub">Paste a Stellar transaction hash and this page shows the same six-stage
pipeline the local explorer shows, as far as the ledger can speak to it. Read-only: it never
signs, never submits, and holds no key. Everything happens in your browser against public
Horizon; no server of ours sees what you paste.</p>
<p class="note"><a href="https://github.com/Zedit42/x402-lens" rel="noreferrer noopener">Source on
GitHub</a> · <a href="/">home</a></p>`;
}

/**
 * One example row: the link, its label and the badge that says what kind of
 * evidence it is.
 *
 * The list is built from `EXAMPLES` rather than retyped here, so the hash the
 * page links to and the hash the tests assert on cannot drift apart.
 */
function exampleRow(example: (typeof EXAMPLES)[number]): string {
  const href = `/tx/${encodeURIComponent(example.hash)}`;
  return `<a href="${escapeHtml(href)}">${escapeHtml(example.label)}<span class="tag">${escapeHtml(example.tag)}</span></a>`;
}

/** The ledger-case link: the one example that carries the arranged receipt. */
function arrangedExampleRow(): string {
  const arranged = EXAMPLES.find((example) => example.arrangedHeader);
  if (arranged === undefined) {
    return "";
  }
  const href = `/tx/${encodeURIComponent(arranged.hash)}?example=header`;
  return `<a href="${escapeHtml(href)}">Load that example header</a> <span class="tag">arranged</span>`;
}

/**
 * Our own payment, named as ours.
 *
 * It is the one example this repository made, so the sentence beside it says
 * that in as many words: the other rows are strangers' transactions found on
 * Horizon, and a reader is entitled to know which is which.
 */
function ourPaymentNote(): string {
  const ours = EXAMPLES.find((example) => example.ours);
  if (ours === undefined) {
    return "";
  }
  return `<p class="note">The last one is <strong>ours</strong>: a real x402 payment this project made
on testnet with a throwaway key that existed only in memory, settled once through the public
x402.org facilitator. The other four are other people's transactions, found by reading Horizon.</p>`;
}

/** The example list: five real testnet transactions, each labelled honestly. */
function examples(): string {
  return `<h2>Try an example</h2>
<p class="note">Five real transactions on testnet. The first is not an x402 payment. The second
has the x402 exact shape and is still not a confirmed payment. The next two are SEP-41 transfers
whose payer sent the transaction itself, which is not the x402 shape.</p>
<p class="examples">
${EXAMPLES.map(exampleRow).join("\n")}
</p>
${ourPaymentNote()}
<p class="note">The ledger case — a facilitator that reported a failure for a transaction the
ledger settled — needs a receipt to compare against. Its header is <em>arranged</em>: it was
constructed for the demo. No facilitator is known to have reported a failure for this
transaction.
${arrangedExampleRow()}</p>`;
}

/** The landing page. */
export function renderHome(initialHash = "", initialHeader = ""): string {
  return `<div class="hero">
<h1>x402-lens · public explorer</h1>
${intro()}
${form(initialHash, initialHeader)}
${examples()}
</div>`;
}

/** The seed refusal: no request made, value not echoed anywhere. */
export function renderSeedRefusal(): string {
  return `<div class="hero"><h1>Refused</h1>
<div class="bad">${escapeHtml(SEED_REFUSAL)}</div>
<p><a href="/">← back</a></p></div>`;
}

/** The signed-payload refusal. */
export function renderSignedPayloadRefusal(): string {
  return `<div class="hero"><h1>Refused</h1>
<div class="bad">${escapeHtml(SIGNED_PAYLOAD_REFUSAL)}</div>
<p><a href="/">← back</a></p></div>`;
}

/** What the page shows when Horizon does not know the hash on either network. */
export function renderNotFound(hash: string): string {
  return `<div class="hero">
<h1>Not found</h1>
<div class="bad"><strong>not found on testnet or mainnet.</strong><br>
Neither Horizon knows the transaction <code>${escapeHtml(hash)}</code>. That is not a statement
about any payment: a transaction that was never broadcast, one still in flight and a hash typed
wrongly all look the same from here.</div>
<p><a href="/">← back</a></p>
</div>`;
}

/** What the page shows when Horizon could not be asked. */
export function renderIndeterminate(hash: string, reason: string): string {
  return `<div class="hero">
<h1>Indeterminate</h1>
<div class="bad"><strong>indeterminate.</strong> The transaction could not be looked up:
${escapeHtml(reason)}. This says nothing about whether the payment happened.</div>
<p class="note"><code>${escapeHtml(hash)}</code></p>
<p><a href="/">← back</a></p>
</div>`;
}

/**
 * The strip that says the receipt below was constructed, not observed.
 *
 * It is shown only when the header came from the example button
 * (`?example=header`), never for a value the user pasted — the page has no way
 * to know where a pasted value came from, and calling it arranged would be a
 * guess. The ledger half of the example is real; the strip says so, because
 * the banner underneath is a statement about a receipt.
 */
function arrangedStrip(): string {
  return `<div class="example-strip">Example: the facilitator reply below is arranged. The ledger record is real.</div>`;
}

/**
 * The big banner: the payment settled while a receipt said the facilitator
 * reported a failure.
 *
 * The wording is about the receipt, not about the world: with `?example=header`
 * the receipt is one this repository constructed, and the sentence below says
 * "The receipt says ..." so that the strip above it and the banner agree.
 */
function settledBanner(): string {
  return `<div class="warn-big">This payment settled. Do not retry.
<span>The receipt says the facilitator reported a failure for this transaction and the ledger
recorded it as successful. A second payment would sit next to one that has already moved
money.</span></div>`;
}

/**
 * The receipt block, shown whenever the user pasted a header value.
 *
 * A receipt whose `transaction` names a different transaction is not this
 * transaction's receipt: nothing was compared, no banner is shown, and the
 * sentence says so instead of pretending the two belong together.
 */
function headerBlock(view: TransactionView): string {
  if (view.headerMismatch !== null) {
    return `<div class="bad"><strong>This receipt is for a different transaction
(${escapeHtml(short(view.headerMismatch))}). It was not compared.</strong><br>
A receipt answers for the transaction it names, and this one names a hash that is not
<code>${escapeHtml(short(view.hash))}</code>. Nothing above used it: no banner, no pipeline stage
built from a receipt, no cause taken from it.</div>`;
  }
  if (view.exampleParameterIgnored) {
    return "";
  }
  if (view.header === null) {
    return `<p class="note">No receipt was supplied, so there is nothing to compare the ledger
with. Paste a PAYMENT-RESPONSE value to see the comparison.</p>`;
  }
  const h = view.header;
  // A receipt with no transaction field is shown as supplied and never
  // compared: it answers for no particular transaction, so there is nothing to
  // compare it against and the sentence says so.
  const unnamed = view.headerUnnamed
    ? `<div class="bad"><strong>This receipt names no transaction, so it was not compared.</strong><br>
A receipt answers for the transaction it names; this one names none. Nothing above used it: no
banner, no pipeline stage built from a receipt, no cause taken from it.</div>`
    : "";
  return `<h2>${view.headerArranged ? "Example receipt (arranged)" : "Receipt you supplied"}</h2>
<dl class="kv">
${kv("header", h.name ?? "(name not given)")}
${kv("present", String(h.present))}
${kv("success", String(h.success))}
${kv("transaction", String(h.transaction))}
${kv("errorReason", String(h.errorReason))}
${kv("problem", String(h.problem))}
</dl>
${unnamed}`;
}

/** One row per stage of the shared six-stage pipeline. */
function pipeline(diagnosis: NonNullable<TransactionView["diagnosis"]>): string {
  const items = ledgerPipelineFor(diagnosis)
    .map(
      (view) =>
        `<li class="${escapeHtml(view.status)}">${String(view.position)}. ${escapeHtml(view.stage)} — ${escapeHtml(stageStatusLabel(view.status))}</li>`,
    )
    .join("\n");
  return `<ul class="pipeline">\n${items}\n</ul>`;
}

/** Renders a transaction the page could read. */
export function renderTransaction(view: TransactionView): string {
  const network = view.network === "testnet" ? "stellar:testnet" : "stellar:pubnet";
  const base = explorerBase(network);
  const txHashLink = escapeHtml(`${base}/tx/${view.hash}`);
  const parts: string[] = [];

  parts.push(`<div class="hero">`);
  if (view.contradiction === "facilitator_failed_ledger_success") {
    if (view.headerArranged) {
      parts.push(arrangedStrip());
    }
    parts.push(settledBanner());
  }

  parts.push(`<h1>${escapeHtml(short(view.hash))}</h1>`);
  parts.push(
    `<p class="sub">${badge(
      view.network === "testnet" ? "found on testnet" : "found on mainnet",
      view.network === "testnet" ? "pending" : "unknown",
    )} ${badge(
      view.successful ? "ledger: successful" : "ledger: failed",
      view.successful ? "ok" : "failed",
    )}</p>`,
  );
  parts.push(
    `<p class="note"><a href="${txHashLink}" rel="noreferrer noopener">${escapeHtml(view.hash)}</a>
<button class="copy" type="button" data-copy="${escapeHtml(view.hash)}">copy</button></p>`,
  );

  parts.push(`<h2>What this is</h2>`);
  if (view.transfer === null) {
    parts.push(
      `<div class="bad"><strong>This transaction does not look like an x402 exact payment on Stellar.</strong><br>
${escapeHtml(view.notTransferReason ?? "the operation is not a SEP-41 transfer")} — so no diagnosis is
shown here rather than one inferred from an operation this page does not recognise.</div>`,
    );
  } else if (!view.shape.shaped) {
    parts.push(
      `<div class="bad"><strong>transfer, not x402-shaped</strong><br>
This transaction calls SEP-41 <code>transfer(from, to, amount)</code> on a token contract, but it does
not have the shape an x402 exact payment has: ${escapeHtml(view.shape.reason ?? "a condition of the shape rule failed")}.
No diagnosis is shown here.</div>`,
    );
  } else {
    parts.push(
      `<p class="lead">Looks like an x402 exact payment</p>
<p class="note">All four conditions hold: the call is <code>transfer</code> with three arguments, the
payer is not the transaction's own source, an authorization entry names the payer, and the root
invocation has no sub-invocations. That is the shape the facilitator's own verification checks. It
does not confirm an x402 payment was made.</p>`,
    );
  }

  parts.push(`<h2>On the ledger</h2>`);
  parts.push(`<dl class="kv">
${kv("network", network)}
${kv("ledger", String(view.ledger))}
${kv("created at", view.createdAt === "" ? "(not reported)" : view.createdAt)}
${kv("envelope", view.feeBump ? "fee bump (the fee was paid by a sponsor)" : "plain transaction")}
</dl>`);

  if (view.transfer !== null) {
    const t = view.transfer;
    // A contract this page can name is named; an unknown one keeps its contract
    // id and gets no unit, because a ticker would be a claim about an asset the
    // page has never seen.
    const asset = knownAsset(t.contract);
    const assetRow =
      asset === null
        ? addressLink(t.contract, base)
        : `${escapeHtml(asset.label)} · ${addressLink(t.contract, base)}`;
    const amountRow =
      asset === null
        ? `${escapeHtml(formatStroops(t.amount))} <span class="note">(${escapeHtml(t.amount)} stroops)</span>`
        : `${escapeHtml(formatStroops(t.amount))} ${escapeHtml(asset.code)} <span class="note">(${escapeHtml(t.amount)} stroops)</span>`;
    parts.push(`<h2>The transfer</h2>
<dl class="kv">
<dt>asset</dt><dd>${assetRow}</dd>
<dt>from</dt><dd>${addressLink(t.from, base)}</dd>
<dt>to</dt><dd>${addressLink(t.to, base)}</dd>
<dt>amount</dt><dd>${amountRow}</dd>
<dt>fee source</dt><dd>${addressLink(view.feeAccount, base)}</dd>
<dt>tx source</dt><dd>${addressLink(view.sourceAccount, base)}
<span class="note">the account that sent the transaction; on an x402 settlement that is the facilitator's, not the payer's</span></dd>
</dl>`);
  } else {
    parts.push(`<h2>Accounts</h2>
<dl class="kv">
<dt>fee source</dt><dd>${addressLink(view.feeAccount, base)}</dd>
<dt>transaction source</dt><dd>${addressLink(view.sourceAccount, base)}</dd>
</dl>`);
  }

  parts.push(headerBlock(view));

  parts.push(`<h2>Pipeline</h2>`);
  if (view.diagnosis === null) {
    parts.push(
      view.transfer === null
        ? `<p class="note">No pipeline is shown: a diagnosis needs a transfer the page could read.</p>`
        : `<p class="note">No pipeline is shown: this transfer is not x402-shaped.</p>`,
    );
  } else {
    const d = view.diagnosis;
    parts.push(
      `<p class="lead">${badge(outcomeLabel(d.outcome), outcomeKind(d.outcome))} ${badge(
        retryableLabel(d.retryable),
        d.retryable ? "pending" : "unknown",
      )}</p>
<p class="note">cause: ${escapeHtml(d.cause ?? "— (no failure reason)")} · stage reached: ${escapeHtml(d.stage)}</p>`,
    );
    parts.push(pipeline(d));
    parts.push(
      `<p class="note">The stages marked <em>not observable from the ledger</em> happened off-chain:
the challenge, the signature, the facilitator's verify and settle calls and the delivery of the
resource all happen between the parties. This page can see what the chain recorded and nothing
else, so it does not fill those in.</p>`,
    );
    parts.push(`<h2>Condition</h2>`);
    parts.push(conditionBlock(d));
  }

  parts.push(`<p><a href="/">← look up another</a></p>`);
  parts.push(`</div>`);

  return parts.join("\n");
}

/** Renders whichever view the evaluator produced. */
export function renderView(view: View): string {
  switch (view.kind) {
    case "not_found":
      return renderNotFound(view.hash);
    case "indeterminate":
      return renderIndeterminate(view.hash, view.reason);
    case "seed_refused":
      return renderSeedRefusal();
    case "tx":
      return renderTransaction(view.transaction);
  }
}

/** The refusal page for a hash box that held something else entirely. */
export function renderBadInput(classified: HashInput): string {
  if (classified.kind === "seed") {
    return renderSeedRefusal();
  }
  if (classified.kind === "signed_payload") {
    return renderSignedPayloadRefusal();
  }
  const reason = classified.kind === "invalid" ? classified.reason : "no hash was given";
  return `<div class="hero"><h1>Not a transaction hash</h1>
<div class="bad">${escapeHtml(reason)}.</div>
<p><a href="/">← back</a></p></div>`;
}
