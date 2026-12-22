/**
 * The page shell both explorers share: the stylesheet, the badge, the weak
 * correlation warning and the condition block.
 *
 * The local explorer and the public web explorer are separate applications but
 * they show the same six-stage picture, so the picture's stylesheet, its badge
 * markup and its two verbatim-text blocks live here rather than in two files
 * that can drift. Everything is a string function over values that have already
 * been escaped through `escapeHtml` at the point of use.
 */

import type { Diagnosis } from "@x402-lens/core";

import { escapeHtml } from "./format.js";

/**
 * The stylesheet, inline.
 *
 * Inline because the explorer must make no external call at all (BUILD_SPEC.md
 * 11): a local page with a local font stack and no request of its own.
 */
export const STYLES = `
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
.pipeline li.not_observable { color: #6e7681; border-style: dotted; }
.lead { font-size: 16px; margin: 12px 0 4px; }
.note { color: #8b949e; font-size: 12px; margin: 4px 0 16px; }
.warn { border-left: 3px solid #d29922; background: #2b2410; padding: 8px 12px; margin: 12px 0; }
.kv { display: grid; grid-template-columns: max-content 1fr; gap: 4px 16px; margin: 8px 0 16px; }
.kv dt { color: #8b949e; }
.kv dd { margin: 0; overflow-wrap: anywhere; }
.cond { border-left: 3px solid #30363d; padding: 8px 12px; background: #161b22; margin: 8px 0 16px; }
`;

/** A status badge whose colour AND text both carry the value. */
export function badge(text: string, kind: string): string {
  return `<span class="badge ${escapeHtml(kind)}">${escapeHtml(text)}</span>`;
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
export function correlationWarning(diagnosis: Diagnosis): string {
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

/** The condition text, rendered verbatim and never rewritten. */
export function conditionBlock(diagnosis: Diagnosis): string {
  return `<div class="cond">${escapeHtml(diagnosis.condition)}</div>
<p class="note">The condition above is reported as diagnosed. This view does not reword it and adds no instruction.</p>`;
}

/**
 * The document shell: a title, an optional extra head (a CSP meta tag, say) and
 * the body of whichever view this is.
 *
 * @param title - Document title, escaped.
 * @param body - Markup already built from escaped parts.
 * @param extraHead - Extra markup for `<head>`, e.g. a CSP meta tag. Static text.
 */
export function pageShell(title: string, body: string, extraHead = ""): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>${extraHead}
<style>${STYLES}</style>
</head>
<body>
${body}
</body>
</html>
`;
}
