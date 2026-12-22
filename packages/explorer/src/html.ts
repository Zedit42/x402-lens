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

import {
  badge,
  conditionBlock,
  correlationWarning,
  outcomeKind,
  outcomeLabel,
  pipelineFor,
  pageShell,
  retryableLabel,
} from "@x402-lens/ui";
import { clipEvidence, escapeHtml, explorerTxUrl, formatStroops } from "@x402-lens/ui";
import type { ListedTrace } from "./store-reader.js";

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
  return pageShell("x402-lens explorer", body);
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
    return pageShell("x402-lens explorer", `${head}\n<p>No attempts stored for this trace.</p>`);
  }
  const sections = attempts
    .map((attempt) => attemptSection(attempt, attempt === newest))
    .join("\n<hr>\n");
  return pageShell(
    `x402-lens · ${traceId}`,
    `${head}\n${correlationWarning(newest.diagnosis)}\n${sections}`,
  );
}

/** A plain-text 404 page. */
export function renderNotFound(what: string): string {
  return pageShell(
    "x402-lens explorer",
    `<h1>Not found</h1>\n<p>${escapeHtml(what)}</p>\n<p><a href="/">← all traces</a></p>`,
  );
}
