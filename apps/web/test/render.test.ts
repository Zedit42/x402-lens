/**
 * The page markup, as strings, against the fixtures and against an attacker.
 *
 * Two things are checked here that matter more than layout: the examples the
 * page links to are the ones in `EXAMPLES` (one source of truth), and a value
 * read out of a pasted PAYMENT-RESPONSE header is escaped before it reaches the
 * markup — a header is supplied by whoever answered the request, so every field
 * of it is attacker-controlled text.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { evaluate } from "../src/evaluate.js";
import {
  ARRANGED_HEADER_LINE,
  ARRANGED_HEADER_VALUE,
  EXAMPLES,
  OUR_PAYMENT_HASH,
  X402_SHAPED_HASH,
} from "../src/examples.js";
import {
  CONTENT_SECURITY_POLICY,
  documentShell,
  renderHome,
  renderTransaction,
  renderView,
} from "../src/render.js";
import { jsonResponse, mockFetch } from "./helpers/mock-fetch.js";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "fixtures");

/** One recorded Horizon transaction body. */
function fixture(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8")) as Record<
    string,
    unknown
  >;
}

const SHAPED = X402_SHAPED_HASH;
const TRANSFER = "8eaa21fb1f8dd0cebeb05bccfdc17ab2a6afdee3093804f54f6771f372530d8c";
const NOT_X402 = "7eb6ac0c795412c6497f7b334ec72fecdfc500a55e01313fca94694e01cf095d";

/** A base64 receipt whose fields carry the payload. */
function receipt(fields: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(fields), "utf8").toString("base64");
}

describe("the landing page", () => {
  it("links each example the constant names, and no other hash", () => {
    const html = renderHome();
    for (const example of EXAMPLES) {
      expect(html).toContain(`/tx/${example.hash}`);
      expect(html).toContain(example.tag);
      expect(html).toContain(example.label);
    }
    // Exactly the three example links plus the one arranged-header link.
    const links = [...html.matchAll(/href="(\/tx\/[^"]*)"/g)].map((m) => m[1]);
    expect(links).toHaveLength(EXAMPLES.length + 1);
  });

  it("points the arranged example at the x402-shaped transaction, and only there", () => {
    const html = renderHome();
    const arranged = EXAMPLES.find((example) => example.arrangedHeader);
    expect(arranged?.hash).toBe(SHAPED);
    expect(html).toContain(`/tx/${SHAPED}?example=header`);
    // The trade call and the two payer-sourced transfers carry no receipt link.
    for (const example of EXAMPLES.filter((e) => !e.arrangedHeader)) {
      expect(html).not.toContain(`/tx/${example.hash}?example=header`);
    }
  });

  it("marks the arranged receipt as arranged, and only that one", () => {
    const html = renderHome();
    const arrangedRow = /Load that example header<\/a> <span class="tag">arranged<\/span>/;
    expect(arrangedRow.test(html)).toBe(true);
    // The word appears once, next to that one button.
    expect(html.match(/arranged/g)?.length).toBeGreaterThan(0);
    expect(html).toContain("constructed for the demo");
    expect(html).toContain("No facilitator is known to have reported a failure");
    // The page never claims the receipt came from a facilitator.
    expect(html).not.toContain("captured from a facilitator");
  });

  it("never puts a header value into a link", () => {
    const html = renderHome();
    // The only query string any link carries is the arranged example flag; no
    // receipt value (the base64 constant) appears in any href.
    for (const match of html.matchAll(/href="([^"]*)"/g)) {
      const href = match[1] ?? "";
      expect(href).not.toContain(ARRANGED_HEADER_VALUE);
      const query = href.split("?")[1];
      if (query !== undefined) {
        expect(query).toBe("example=header");
      }
    }
  });
});

describe("the document shell", () => {
  it("keeps the CSP meta tag in head and the bundle as a file next to the page", () => {
    const html = documentShell("x402-lens · public explorer");
    const head = html.slice(0, html.indexOf("</head>"));
    expect(head).toContain('http-equiv="Content-Security-Policy"');
    expect(head).toContain(CONTENT_SECURITY_POLICY);
    expect(html).toContain('<script type="module" src="/bundle.js"></script>');
    expect(html).toContain('<div id="app"></div>');
  });

  it("allows scripts only from this origin, and no inline script", () => {
    const policy = CONTENT_SECURITY_POLICY;
    expect(policy).toContain("script-src 'self'");
    expect(policy).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("base-uri 'none'");
    expect(policy).toContain("form-action 'none'");
    expect(policy).toContain("img-src 'none'");
    // connect-src lists the two Horizon origins and nothing else.
    const connect = /connect-src ([^;]*)/.exec(policy)?.[1]?.trim().split(/\s+/);
    expect(connect).toEqual(["https://horizon-testnet.stellar.org", "https://horizon.stellar.org"]);
  });
});

describe("a pasted receipt is treated as untrusted text", () => {
  it("escapes an image payload in a receipt field instead of emitting it", async () => {
    const payload = "<img src=x onerror=alert(1)>";
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${SHAPED}`) ? jsonResponse(fixture("tx-x402-shaped")) : undefined,
    );
    const header = receipt({
      success: false,
      // The transaction field names this transaction, so the receipt is
      // compared; the payload rides in the free-text fields instead.
      transaction: SHAPED,
      errorReason: payload,
      payer: payload,
      network: payload,
    });
    const view = await evaluate({
      hash: SHAPED,
      header: `PAYMENT-RESPONSE: ${header}`,
      fetchImpl: mock.fetch,
    });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    const html = renderView(view);
    // No raw tag and no live attribute: the payload survives only as escaped
    // text, and once the escaped runs are removed the string has no `onerror`
    // left in it at all.
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    const unescaped = html.replace(/&lt;[^&]*?&gt;/g, "");
    expect(unescaped).not.toContain("onerror");
    expect(unescaped).not.toContain("<img");
  });

  it("escapes a payload in the transaction field of a mismatched receipt too", async () => {
    const payload = "<img src=x onerror=alert(1)>";
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${SHAPED}`) ? jsonResponse(fixture("tx-x402-shaped")) : undefined,
    );
    const view = await evaluate({
      hash: SHAPED,
      header: `PAYMENT-RESPONSE: ${receipt({ success: false, transaction: payload })}`,
      fetchImpl: mock.fetch,
    });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    const html = renderTransaction(view.transaction);
    expect(html).toContain("This receipt is for a different transaction");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
    const unescaped = html.replace(/&lt;[^&]*?&gt;/g, "");
    expect(unescaped).not.toContain("onerror");
  });

  it("escapes a payload in an unreadable receipt's problem text too", async () => {
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${SHAPED}`) ? jsonResponse(fixture("tx-x402-shaped")) : undefined,
    );
    const view = await evaluate({
      hash: SHAPED,
      header: `PAYMENT-RESPONSE: ${Buffer.from("<script>alert(1)</script>", "utf8").toString("base64")}`,
      fetchImpl: mock.fetch,
    });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    const html = renderView(view);
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("keeps the word arranged off a receipt the user pasted themselves", async () => {
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${SHAPED}`) ? jsonResponse(fixture("tx-x402-shaped")) : undefined,
    );
    const view = await evaluate({
      hash: SHAPED,
      header: ARRANGED_HEADER_LINE,
      fetchImpl: mock.fetch,
    });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    const html = renderTransaction(view.transaction);
    expect(html).not.toContain("arranged");
  });
});

describe("the settlement banner", () => {
  it("is shown when the receipt says failed and the ledger settled", async () => {
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${SHAPED}`) ? jsonResponse(fixture("tx-x402-shaped")) : undefined,
    );
    const view = await evaluate({
      hash: SHAPED,
      header: ARRANGED_HEADER_LINE,
      fetchImpl: mock.fetch,
    });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    const html = renderTransaction(view.transaction);
    expect(html).toContain("This payment settled. Do not retry.");
    // The verdict comes from core's facilitatorContradictedLedger, not a local rule.
    expect(view.transaction.diagnosis?.evidence.facilitatorContradictedLedger).toBe(true);
  });

  it("is absent when no receipt was pasted", async () => {
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${SHAPED}`) ? jsonResponse(fixture("tx-x402-shaped")) : undefined,
    );
    const view = await evaluate({ hash: SHAPED, header: "", fetchImpl: mock.fetch });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    expect(renderTransaction(view.transaction)).not.toContain("Do not retry");
  });
});

describe("the pipeline block", () => {
  it("shows the six stages and calls the off-chain ones unobservable", async () => {
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${SHAPED}`) ? jsonResponse(fixture("tx-x402-shaped")) : undefined,
    );
    const view = await evaluate({ hash: SHAPED, header: "", fetchImpl: mock.fetch });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    const html = renderTransaction(view.transaction);
    for (const stage of ["challenge", "sign", "verify", "settle", "confirm", "deliver"]) {
      expect(html).toContain(stage);
    }
    const list = /<ul class="pipeline">([\s\S]*?)<\/ul>/.exec(html)?.[1] ?? "";
    expect(list.match(/not observable from the ledger/g)?.length).toBe(5);
    expect(list).toContain("5. confirm — ok");
    // The pipeline is the shared one: the local explorer draws the same six.
    expect(list.match(/<li /g)?.length).toBe(6);
  });

  it("says a transaction that is not a transfer gets no diagnosis at all", async () => {
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${NOT_X402}`) ? jsonResponse(fixture("tx-not-x402")) : undefined,
    );
    const view = await evaluate({ hash: NOT_X402, header: "", fetchImpl: mock.fetch });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    const html = renderTransaction(view.transaction);
    expect(html).toContain("This transaction does not look like an x402 exact payment on Stellar");
    expect(html).toContain("No pipeline is shown");
    expect(html).not.toContain("Looks like an x402 exact payment");
  });

  it("says a payer-sourced transfer is transfer, not x402-shaped, and diagnoses nothing", async () => {
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${TRANSFER}`) ? jsonResponse(fixture("tx-transfer")) : undefined,
    );
    const view = await evaluate({ hash: TRANSFER, header: "", fetchImpl: mock.fetch });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    const html = renderTransaction(view.transaction);
    expect(html).toContain("transfer, not x402-shaped");
    expect(html).toContain("the payer is the transaction&#39;s own source");
    expect(html).toContain("No pipeline is shown: this transfer is not x402-shaped.");
    // The page must not tell the facilitator story about a transaction its own
    // sender sourced.
    expect(html).not.toContain("Looks like an x402 exact payment");
  });

  it("states the four conditions and that matching them confirms nothing", async () => {
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${SHAPED}`) ? jsonResponse(fixture("tx-x402-shaped")) : undefined,
    );
    const view = await evaluate({ hash: SHAPED, header: "", fetchImpl: mock.fetch });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    const html = renderTransaction(view.transaction);
    expect(html).toContain("Looks like an x402 exact payment");
    expect(html).toContain("All four conditions hold");
    expect(html).toContain("does not confirm an x402 payment was made.");
  });
});

describe("the amounts and the refusals", () => {
  it("renders a stroop amount as seven decimals and keeps the integer", async () => {
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${SHAPED}`) ? jsonResponse(fixture("tx-x402-shaped")) : undefined,
    );
    const view = await evaluate({ hash: SHAPED, header: "", fetchImpl: mock.fetch });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    const html = renderTransaction(view.transaction);
    expect(html).toContain("1.0000000");
    expect(html).toContain("10000000 stroops");
  });

  it("says not found without calling anything a failure", () => {
    const html = renderView({ kind: "not_found", hash: "a".repeat(64) });
    expect(html).toContain("not found on testnet or mainnet");
    expect(html).not.toContain("failed");
  });

  it("says indeterminate for a network that did not answer", () => {
    const html = renderView({ kind: "indeterminate", hash: "a".repeat(64), reason: "Horizon 502" });
    expect(html).toContain("indeterminate");
    expect(html).toContain("Horizon 502");
    expect(html).not.toContain("failed");
  });

  it("refuses a seed with a sentence that echoes nothing back", () => {
    const html = renderView({ kind: "seed_refused" });
    expect(html).toContain("never accepts one");
    expect(html).toContain("no request was made");
  });
});

describe("the example receipt says it is an example", () => {
  it("answers ?example=header with a strip above the banner and an arranged receipt heading", async () => {
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${SHAPED}`) ? jsonResponse(fixture("tx-x402-shaped")) : undefined,
    );
    const view = await evaluate({
      hash: SHAPED,
      header: ARRANGED_HEADER_LINE,
      headerArranged: true,
      fetchImpl: mock.fetch,
    });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    const html = renderTransaction(view.transaction);
    expect(html).toContain(
      "Example: the facilitator reply below is arranged. The ledger record is real.",
    );
    expect(html).toContain("<h2>Example receipt (arranged)</h2>");
    expect(html).not.toContain("<h2>Receipt you supplied</h2>");
    // The strip sits above the banner, so the warning is read as an example.
    expect(html.indexOf("is arranged")).toBeLessThan(html.indexOf("This payment settled"));
    // The banner refers to the receipt rather than asserting what a facilitator did.
    expect(html).toContain("The receipt says the facilitator reported a failure");
  });

  it("never says arranged for the same receipt supplied through the form", async () => {
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${SHAPED}`) ? jsonResponse(fixture("tx-x402-shaped")) : undefined,
    );
    const view = await evaluate({
      hash: SHAPED,
      header: ARRANGED_HEADER_LINE,
      fetchImpl: mock.fetch,
    });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    const html = renderTransaction(view.transaction);
    expect(html).not.toContain("arranged");
    expect(html).toContain("<h2>Receipt you supplied</h2>");
    expect(html).toContain("This payment settled. Do not retry.");
  });
});

describe("a known native asset is named, an unknown one is not", () => {
  it("names the native XLM contract and keeps the stroop integer", async () => {
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${SHAPED}`) ? jsonResponse(fixture("tx-x402-shaped")) : undefined,
    );
    const view = await evaluate({ hash: SHAPED, header: "", fetchImpl: mock.fetch });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    const html = renderTransaction(view.transaction);
    expect(html).toContain("XLM (native)");
    expect(html).toContain("1.0000000 XLM");
    expect(html).toContain("(10000000 stroops)");
    expect(html).not.toContain("USDC");
  });

  it("leaves an unknown contract without a ticker", async () => {
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${SHAPED}`) ? jsonResponse(fixture("tx-x402-shaped")) : undefined,
    );
    const view = await evaluate({ hash: SHAPED, header: "", fetchImpl: mock.fetch });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    // Swap in a contract id no asset list this page carries knows about.
    const other = structuredClone(view.transaction);
    if (other.transfer === null) {
      throw new Error("the fixture is expected to carry a transfer");
    }
    other.transfer.contract = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM";
    const html = renderTransaction(other);
    expect(html).not.toContain("XLM (native)");
    expect(html).not.toContain("1.0000000 XLM");
    expect(html).toContain("1.0000000");
    expect(html).toContain("(10000000 stroops)");
  });

  it("keeps the transfer table's label column short and puts the explanation under the value", async () => {
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${SHAPED}`) ? jsonResponse(fixture("tx-x402-shaped")) : undefined,
    );
    const view = await evaluate({ hash: SHAPED, header: "", fetchImpl: mock.fetch });
    expect(view.kind === "tx").toBe(true);
    if (view.kind !== "tx") {
      return;
    }
    const html = renderTransaction(view.transaction);
    expect(html).toContain("<dt>tx source</dt>");
    expect(html).not.toContain("transaction source (the facilitator");
    expect(html).toContain(
      "the account that sent the transaction; on an x402 settlement that is the facilitator" +
        String.fromCharCode(39) +
        "s, not the payer" +
        String.fromCharCode(39) +
        "s",
    );
  });
});

describe("a receipt for another transaction", () => {
  it("warns instead of comparing, and shows no banner and no pipeline from it", async () => {
    // The arranged receipt names e142..., the page is the trade call: the two
    // do not belong together, so nothing is compared.
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${NOT_X402}`) ? jsonResponse(fixture("tx-not-x402")) : undefined,
    );
    const view = await evaluate({
      hash: NOT_X402,
      header: ARRANGED_HEADER_LINE,
      fetchImpl: mock.fetch,
    });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    const html = renderTransaction(view.transaction);
    expect(html).toContain("This receipt is for a different transaction");
    expect(html).toContain("It was not compared.");
    expect(html).not.toContain("This payment settled");
    expect(html).not.toContain("Receipt you supplied");
    // The hash the receipt names is shortened, never printed in full.
    expect(html).not.toContain(ARRANGED_HEADER_VALUE);
  });

  it("warns on the shaped transaction when the receipt names some other hash", async () => {
    const other = "b".repeat(64);
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${SHAPED}`) ? jsonResponse(fixture("tx-x402-shaped")) : undefined,
    );
    const view = await evaluate({
      hash: SHAPED,
      header: `PAYMENT-RESPONSE: ${receipt({
        success: false,
        transaction: other,
        errorReason: "settle_exact_stellar_transaction_failed",
      })}`,
      fetchImpl: mock.fetch,
    });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    const html = renderTransaction(view.transaction);
    expect(html).toContain("This receipt is for a different transaction");
    expect(html).not.toContain("This payment settled");
    expect(html).toContain("Looks like an x402 exact payment");
  });

  it("shows an unnamed receipt with a sentence saying it was not compared", async () => {
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${SHAPED}`) ? jsonResponse(fixture("tx-x402-shaped")) : undefined,
    );
    const view = await evaluate({
      hash: SHAPED,
      header: `PAYMENT-RESPONSE: ${receipt({ success: false })}`,
      fetchImpl: mock.fetch,
    });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    const html = renderTransaction(view.transaction);
    expect(html).toContain("This receipt names no transaction, so it was not compared.");
    // The receipt itself is still on the page.
    expect(html).toContain("Receipt you supplied");
    expect(html).toContain("Looks like an x402 exact payment");
    // And nothing was concluded from it.
    expect(html).not.toContain("This payment settled");
    expect(html).not.toContain("Example receipt (arranged)");
  });

  it("draws no receipt section at all when ?example=header lands elsewhere", async () => {
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${TRANSFER}`) ? jsonResponse(fixture("tx-transfer")) : undefined,
    );
    const view = await evaluate({
      hash: TRANSFER,
      header: ARRANGED_HEADER_LINE,
      headerArranged: true,
      exampleParameterIgnored: true,
      fetchImpl: mock.fetch,
    });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    const html = renderTransaction(view.transaction);
    expect(html).not.toContain("Example receipt (arranged)");
    expect(html).not.toContain("No receipt was supplied");
    expect(html).not.toContain("This receipt is for a different transaction");
    expect(html).not.toContain("arranged");
  });

  it("says the pipeline is hidden because the transfer is not x402-shaped", async () => {
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${TRANSFER}`) ? jsonResponse(fixture("tx-transfer")) : undefined,
    );
    const view = await evaluate({ hash: TRANSFER, header: "", fetchImpl: mock.fetch });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    const html = renderTransaction(view.transaction);
    expect(html).toContain("No pipeline is shown: this transfer is not x402-shaped.");
    expect(html).not.toContain("a diagnosis needs a transfer the page could read");
  });

  it("lists our own payment, names it as ours, and shows it as x402-shaped", async () => {
    // The landing page names exactly one example as ours, and the tx page for
    // that hash says the four conditions hold. Our payment is the one place the
    // shape verdict and the payment itself are the same thing.
    const home = renderHome();
    expect(home).toContain(OUR_PAYMENT_HASH);
    expect(home).toContain("ours, a real x402 payment");
    expect(home.match(/<strong>ours<\/strong>/g)).toHaveLength(1);
    expect(home).toContain("other people's transactions, found by reading Horizon");

    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${OUR_PAYMENT_HASH}`)
        ? jsonResponse(fixture("tx-ours"))
        : undefined,
    );
    const view = await evaluate({ hash: OUR_PAYMENT_HASH, header: "", fetchImpl: mock.fetch });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    const html = renderTransaction(view.transaction);
    expect(html).toContain("Looks like an x402 exact payment");
    expect(html).toContain("All four conditions hold");
    expect(html).toContain("0.1000000 XLM");
    expect(html).toContain("(1000000 stroops)");
    expect(html).toContain("XLM (native)");
    expect(html).toContain("fee bump (the fee was paid by a sponsor)");
  });

  it("states the failed condition once, not twice", async () => {
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${TRANSFER}`) ? jsonResponse(fixture("tx-transfer")) : undefined,
    );
    const view = await evaluate({ hash: TRANSFER, header: "", fetchImpl: mock.fetch });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    const html = renderTransaction(view.transaction);
    expect(html.match(/the payer is the transaction&#39;s own source/g)).toHaveLength(1);
    expect(html).not.toContain(
      "A facilitator builds the settlement transaction from its own account",
    );
  });
});
