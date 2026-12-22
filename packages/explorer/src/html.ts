/**
 * The HTML for the explorer, built as strings and escaped at the point of use.
 *
 * There is no framework here and no template engine: the UI is one list view and
 * one detail view over a local database, and a dependency-free renderer is the
 * least amount of code that can be trusted to escape. Every value that came from
 * the store passes through `escapeHtml` before it reaches the markup, which is
 * the rule BUILD_SPEC.md:194 states as "render as text, never as HTML".
 *
 * Nothing in this file writes an attribute or a script body from data. The only
 * dynamic markup is text nodes and the `href` of a stellar.expert link, and that
 * href is built from a hash that has been validated as 64 hex characters.
 */

import type { Diagnosis, StoredAttempt } from "@x402-lens/core";

import { clipEvidence, escapeHtml, explorerTxUrl, formatStroops } from "./format.js";
import { pipelineFor } from "./pipeline.js";
import type { ListedTrace } from "./store-reader.js";

/**
 * The stylesheet, inline.
 *
 * Inline because the explorer must make no external call at all (BUILD_SPEC.md
 * 11): a local page with a local font stack and no request of its own.
 */
const STYLES = `
:root { color-scheme: dark; }
* { box-sizing: border-box; }
body { margin: 0; padding: 32px; background: #0d1117; color: #e6edf3;
  font: 14px/1.55 ui-monospace, SFMono-Regular, Menlo, monospace; }
h1 { font-size: 18px; margin: 0 0 4px; }
h2 { font-size: 15px; margin: 28px 0 8px; }
a { color: #58a6ff; }
.sub { color: #8b949e; margin: 0 0 24px; }
table { border-collapse: collapse; width: 100%; }
th, td { text-align: left; padding: 6px 10px; border-bottom: 1px solid #21262d; vertical-align: top; }
th { color: #8b949e; font-weight: 600; font-size: 12px; text-transform: uppercase; letter-spacing: .04em; }
tr:hover td { background: #161b22; }
.badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 12px;
  border: 1px solid transparent; white-space: nowrap; }
.badge.ok { background: #0f2a17; color: #3fb950; border-color: #238636; }
.badge.failed { background: #2d1417; color: #f85149; border-color: #8b2c30; }
.badge.pending { background: #2b2410; color: #d29922; border-color: #7d5b12; }
.badge.unknown { background: #1c2128; color: #8b949e; border-color: #30363d; }
.pipeline { display: flex; gap: 8px; flex-wrap: wrap; margin: 12px 0 4px; padding: 0; list-style: none; }
.pipeline li { padding: 6px 12px; border-radius: 6px; border: 1px solid #30363d; background: #161b22; }
.pipeline li.ok { border-color: #238636; color: #3fb950; }
.pipeline li.failed { border-color: #8b2c30; background: #2d1417; color: #f85149; font-weight: 600; }
.pipeline li.pending { border-color: #7d5b12; background: #2b2410; color: #d29922; font-weight: 600; }
.pipeline li.not_reached { color: #6e7681; border-style: dashed; }
.lead { font-size: 16px; margin: 12px 0 4px; }
.note { color: #8b949e; font-size: 12px; margin: 4px 0 16px; }
.warn { border-left: 3px solid #d29922; background: #2b2410; padding: 8px 12px; margin: 12px 0; }
.kv { display: grid; grid-template-columns: max-content 1fr; gap: 4px 16px; margin: 8px 0 16px; }
.kv dt { color: #8b949e; }
.kv dd { margin: 0; overflow-wrap: anywhere; }
.cond { border-left: 3px solid #30363d; padding: 8px 12px; background: #161b22; margin: 8px 0 16px; }
`;

/** The page shell: a title, a subtitle and the body of whichever view this is. */
function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${STYLES}</style>
</head>
<body>
${body}
</body>
</html>
`;
}

/** A status badge whose colour AND text both carry the value. */
function badge(text: string, kind: string): string {
  return `<span class="badge ${escapeHtml(kind)}">${escapeHtml(text)}</span>`;
}

/**
 * How one outcome is written in the UI.
 *
 * The wording, not only the colour, has to distinguish the three outcomes: a
 * `settlement_pending` payment must not read as a failed one. `failed` is
 * "failed", `ok` is "settled", `settlement_pending` is "pending — not settled
 * yet", and the spec's own term is kept next to it.
 */
export function outcomeLabel(outcome: Diagnosis["outcome"]): string {
  switch (outcome) {
    case "ok":
      return "ok — settled";
    case "failed":
      return "failed";
    case "settlement_pending":
      return "settlement_pending — not settled yet";
  }
}

/** The badge class an outcome maps to. */
function outcomeKind(outcome: Diagnosis["outcome"]): string {
  switch (outcome) {
    case "ok":
      return "ok";
    case "failed":
      return "failed";
    case "settlement_pending":
      return "pending";
  }
}

/** How `retryable` is written: the word, not just a colour. */
export function retryableLabel(retryable: boolean): string {
  return retryable ? "retryable: yes" : "retryable: no";
}

/**
 * The list view: every trace, newest first, filterable by outcome.
 *
 * @param traces - Traces in display order.
 * @param filter - The outcome being filtered on, or null for all.
 */
export function renderList(traces: ListedTrace[], filter: Diagnosis["outcome"] | null): string {
  const filters = ["", "ok", "failed", "settlement_pending"]
    .map((value) => {
      const label = value === "" ? "all" : outcomeLabel(value as Diagnosis["outcome"]);
      const href = value === "" ? "/" : `/?outcome=${value}`;
      const active =
        (value === "" && filter === null) || value === filter ? " <strong>(showing)</strong>" : "";
      return `<a href="${href}">${escapeHtml(label)}</a>${active}`;
    })
    .join(" · ");

  const rows = traces
    .map((trace) => {
      const d = trace.latest.diagnosis;
      const href = `/trace/${encodeURIComponent(trace.traceId)}`;
      const attempts = trace.attempts.length;
      return `<tr>
<td><a href="${href}">${escapeHtml(trace.traceId)}</a>${attempts > 1 ? ` <span class="note">${String(attempts)} attempts</span>` : ""}</td>
<td>${badge(outcomeLabel(d.outcome), outcomeKind(d.outcome))}</td>
<td>${escapeHtml(d.cause ?? "—")}</td>
<td>${escapeHtml(d.stage)}</td>
<td>${badge(retryableLabel(d.retryable), d.retryable ? "pending" : "unknown")}</td>
<td>${escapeHtml(formatStroops(d.evidence.requestedAmount))}</td>
</tr>`;
    })
    .join("\n");

  const body = `<h1>x402-lens explorer</h1>
<p class="sub">Read-only view of the local trace store. Nothing here can write to it.</p>
<p>Filter: ${filters}</p>
<table>
<thead><tr><th>trace</th><th>outcome</th><th>cause</th><th>stage</th><th>retryable</th><th>amount</th></tr></thead>
<tbody>
${rows.length > 0 ? rows : `<tr><td colspan="6">No traces stored yet.</td></tr>`}
</tbody>
</table>`;
  return page("x402-lens explorer", body);
}

/** The condition text, rendered verbatim and never rewritten. */
function conditionBlock(diagnosis: Diagnosis): string {
  return `<div class="cond">${escapeHtml(diagnosis.condition)}</div>
<p class="note">The condition above is reported as diagnosed. This view does not reword it and adds no instruction.</p>`;
}

/** One key/value row, both sides escaped. */
function kv(key: string, value: string): string {
  return `<dt>${escapeHtml(key)}</dt><dd>${escapeHtml(value)}</dd>`;
}

/** The evidence block: what we observed, verbatim, clipped only if huge. */
function evidenceBlock(diagnosis: Diagnosis): string {
  const e = diagnosis.evidence;
  const rows = [
    kv("payerAccountExists", String(e.payerAccountExists)),
    kv("payerNativeBalance", String(e.payerNativeBalance)),
    kv("trustlineExists", String(e.trustlineExists)),
    kv("assetBalance", String(e.assetBalance)),
    kv(
      "requestedAsset",
      e.requestedAsset === null ? "null" : `${e.requestedAsset.code} / ${e.requestedAsset.issuer}`,
    ),
    kv("requestedAmount", String(e.requestedAmount)),
    kv("network", String(e.network)),
    kv("account", String(e.account)),
    kv("accountRole", String(e.accountRole)),
    kv("payeeAccount", String(e.payeeAccount)),
    kv("payeeTrustlineExists", String(e.payeeTrustlineExists)),
    kv("paymentResponseHeaderPresent", String(e.paymentResponseHeaderPresent)),
    kv("paymentResponseHeaderName", String(e.paymentResponseHeaderName)),
    kv("facilitatorStatus", String(e.facilitatorStatus)),
    kv("facilitatorReason", String(e.facilitatorReason)),
    kv("facilitatorContradictedLedger", String(e.facilitatorContradictedLedger)),
    kv("simulationError", clipEvidence(String(e.simulationError))),
    kv("clientExceptionName", String(e.clientExceptionName)),
    kv("clientExceptionMessage", clipEvidence(String(e.clientExceptionMessage))),
    kv("paymentDigest", String(e.paymentDigest)),
    kv("traceCorrelation", e.traceCorrelation),
    kv("probesRunAt", e.probesRunAt),
  ].join("\n");
  return `<dl class="kv">\n${rows}\n</dl>`;
}

/**
 * The warning shown when a trace was correlated by parameters alone.
 *
 * `traceCorrelation: "parameters"` means the id was derived from network,
 * payer, payee, asset and amount, with no signed payload to tell two payments
 * apart. Two separate payments with the same parameters then land under one
 * trace and look like retries of one payment. The page says so rather than
 * presenting the grouping as certain (docs/SDK_NOTES.md 25).
 */
function correlationWarning(diagnosis: Diagnosis): string {
  if (diagnosis.evidence.traceCorrelation !== "parameters") {
    return "";
  }
  return [
    `<div class="warn">`,
    `<strong>Weak correlation.</strong> This trace was grouped by payment parameters only`,
    `(network, payer, payee, asset, amount) because no signed payload was available.`,
    `Two separate payments with the same parameters would appear here as one payment`,
    `with multiple attempts.`,
    `</div>`,
  ].join(" ");
}

/** One settlement attempt, as a section of the detail view. */
function attemptSection(attempt: StoredAttempt, isNewest: boolean): string {
  const d = attempt.diagnosis;
  const stages = pipelineFor(d)
    .map(
      (view) =>
        `<li class="${view.status}">${String(view.position)}. ${escapeHtml(view.stage)} — ${escapeHtml(view.status)}</li>`,
    )
    .join("\n");

  const explorer = explorerTxUrl(d.transaction, d.evidence.network);
  const link =
    explorer === null
      ? `<p class="note">No transaction hash was broadcast, so there is no stellar.expert link.</p>`
      : `<p><a href="${escapeHtml(explorer)}" rel="noreferrer noopener">${escapeHtml(explorer)}</a></p>`;

  const stopped = pipelineFor(d).find((view) => view.isStoppedStage);

  return `<h2>Attempt ${String(attempt.sequence)}${isNewest ? " (newest)" : ""} · ${escapeHtml(attempt.recordedAt)}</h2>
<p class="lead">${badge(outcomeLabel(d.outcome), outcomeKind(d.outcome))} ${badge(retryableLabel(d.retryable), d.retryable ? "pending" : "unknown")}</p>
<p class="note">stage reached: ${escapeHtml(d.stage)} · cause: ${escapeHtml(d.cause ?? "— (no failure reason)")}</p>
<ul class="pipeline">${stages}</ul>
${
  stopped === undefined
    ? ""
    : `<p class="note">${
        stopped.status === "pending" ? "Stopped at stage" : "Failing stage"
      }: <strong>${escapeHtml(stopped.stage)}</strong> (${escapeHtml(stopped.status)})</p>`
}
<h3>condition</h3>
${conditionBlock(d)}
<h3>evidence</h3>
${evidenceBlock(d)}
<h3>transaction</h3>
${link}
<p class="note">settlement: hash=${escapeHtml(String(d.settlement.hash))} resolved=${escapeHtml(String(d.settlement.resolved))} resolvedBy=${escapeHtml(d.settlement.resolvedBy)} ledgerOutcome=${escapeHtml(String(d.settlement.ledgerOutcome))}</p>`;
}

/**
 * The detail view: one payment, every attempt under it, newest last.
 *
 * Multiple settlement attempts are shown as ONE payment with an attempt list
 * (BUILD_SPEC.md:181, 254) — the page heading is the payment, the sections are
 * its attempts.
 */
export function renderTrace(traceId: string, attempts: StoredAttempt[]): string {
  const newest = attempts[attempts.length - 1];
  const head = `<h1>${escapeHtml(traceId)}</h1>
<p class="sub">One payment, ${String(attempts.length)} settlement attempt${attempts.length === 1 ? "" : "s"}.
<p><a href="/">← all traces</a></p>`;
  if (newest === undefined) {
    return page("x402-lens explorer", `${head}\n<p>No attempts stored for this trace.</p>`);
  }
  const sections = attempts
    .map((attempt) => attemptSection(attempt, attempt === newest))
    .join("\n<hr>\n");
  return page(
    `x402-lens · ${traceId}`,
    `${head}\n${correlationWarning(newest.diagnosis)}\n${sections}`,
  );
}

/** A plain-text 404 page. */
export function renderNotFound(what: string): string {
  return page(
    "x402-lens explorer",
    `<h1>Not found</h1>\n<p>${escapeHtml(what)}</p>\n<p><a href="/">← all traces</a></p>`,
  );
}
