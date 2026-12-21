import { describe, expect, it } from "vitest";
import { diagnose } from "../src/index.js";
import {
  ASSET,
  HASH,
  PAYEE,
  PAYER,
  account,
  clientException,
  exchange,
  probes,
  requirements,
  resolution,
  settle,
  tx,
  verify,
} from "./helpers/fixtures.js";

describe("rule 1 — the uncertainty gate", () => {
  it("settle_exact_stellar_transaction_failed + hash + no resolution → pending, not retryable", async () => {
    const d = await diagnose(
      exchange({
        facilitator: settle({
          success: false,
          errorReason: "settle_exact_stellar_transaction_failed",
          transaction: HASH,
        }),
      }),
    );
    expect(d.outcome).toBe("settlement_pending");
    expect(d.retryable).toBe(false);
    expect(d.cause).toBe("settlement_pending");
    expect(d.transaction).toBe(HASH);
    expect(d.evidence.facilitatorReason).toBe("settle_exact_stellar_transaction_failed");
  });

  it("unexpected_settle_error + hash + no resolution → pending, not retryable", async () => {
    const d = await diagnose(
      exchange({
        facilitator: settle({
          success: false,
          errorReason: "unexpected_settle_error",
          transaction: HASH,
        }),
      }),
    );
    expect(d.outcome).toBe("settlement_pending");
    expect(d.retryable).toBe(false);
    expect(d.cause).toBe("settlement_pending");
  });

  it("the gate outranks a submission-retryable code when a hash is present too", async () => {
    const d = await diagnose(
      exchange({
        facilitator: settle({
          errorReason: "settle_exact_stellar_transaction_submission_retryable",
          transaction: HASH,
          extra: { retryable: true },
        }),
      }),
    );
    expect(d.outcome).toBe("settlement_pending");
    expect(d.retryable).toBe(false);
  });

  it("the gate condition asks for ledger verification, not for an action", async () => {
    const d = await diagnose(
      exchange({
        facilitator: settle({
          errorReason: "settle_exact_stellar_transaction_failed",
          transaction: HASH,
        }),
      }),
    );
    expect(d.condition).toContain(HASH);
    expect(d.condition.toLowerCase()).toContain("has not yet settled");
  });
});

describe("rule 2 — a resolved settlement", () => {
  it("ledger says success while the facilitator reported failure → ok, not retryable", async () => {
    const d = await diagnose(
      exchange({
        facilitator: settle({
          errorReason: "settle_exact_stellar_transaction_failed",
          transaction: HASH,
        }),
        resolution: resolution({ resolved: true, resolvedBy: "ledger", ledgerOutcome: "success" }),
      }),
    );
    expect(d.outcome).toBe("ok");
    expect(d.cause).toBeNull();
    expect(d.retryable).toBe(false);
    expect(d.evidence.facilitatorContradictedLedger).toBe(true);
    expect(d.evidence.facilitatorReason).toBe("settle_exact_stellar_transaction_failed");
    expect(d.condition).toContain(HASH);
  });

  it("ledger says failed → failed, cause from the ledger, not the code", async () => {
    const d = await diagnose(
      exchange({
        facilitator: settle({
          errorReason: "settle_exact_stellar_transaction_failed",
          transaction: HASH,
        }),
        resolution: resolution({ resolved: true, resolvedBy: "ledger", ledgerOutcome: "failed" }),
      }),
    );
    expect(d.outcome).toBe("failed");
    expect(d.retryable).toBe(false);
    expect(d.transaction).toBe(HASH);
  });

  it("ledger says not_found → still pending, never failed", async () => {
    const d = await diagnose(
      exchange({
        facilitator: settle({
          errorReason: "settle_exact_stellar_transaction_failed",
          transaction: HASH,
        }),
        resolution: resolution({
          resolved: false,
          resolvedBy: "ledger",
          ledgerOutcome: "not_found",
        }),
      }),
    );
    expect(d.outcome).toBe("settlement_pending");
    expect(d.retryable).toBe(false);
  });

  it("a facilitator success resolves the hash it reported", async () => {
    const d = await diagnose(
      exchange({ facilitator: settle({ success: true, transaction: HASH }) }),
    );
    expect(d.outcome).toBe("ok");
    expect(d.cause).toBeNull();
    expect(d.retryable).toBe(false);
    expect(d.transaction).toBe(HASH);
    expect(d.evidence.facilitatorContradictedLedger).toBe(false);
  });

  it("probes are asked for the hash when the caller injected a ledger reader", async () => {
    const readHashes: string[] = [];
    const d = await diagnose(
      exchange({
        facilitator: settle({
          errorReason: "settle_exact_stellar_transaction_failed",
          transaction: HASH,
        }),
        probes: {
          readAccount: () => Promise.resolve(account()),
          readTransaction: ({ hash }) => {
            readHashes.push(hash);
            return Promise.resolve(tx("success"));
          },
        },
      }),
    );
    expect(readHashes).toEqual([HASH]);
    expect(d.outcome).toBe("ok");
    expect(d.settlement.resolvedBy).toBe("ledger");
  });

  it("a successful reply with no hash runs no probes at all", async () => {
    let called = 0;
    const d = await diagnose(
      exchange({
        facilitator: settle({ success: true, transaction: "" }),
        probes: {
          readAccount: () => {
            called += 1;
            return Promise.resolve(account());
          },
          readTransaction: () => {
            called += 1;
            return Promise.resolve(tx("success"));
          },
        },
      }),
    );
    expect(called).toBe(0);
    expect(d.outcome).toBe("ok");
  });
});

describe("rule 3 — the submission-retryable shape", () => {
  it("submission_retryable + extra.retryable=true + empty hash → retryable=true", async () => {
    const d = await diagnose(
      exchange({
        facilitator: settle({
          errorReason: "settle_exact_stellar_transaction_submission_retryable",
          transaction: "",
          extra: { rpcStatus: "TRY_AGAIN_LATER", retryable: true },
        }),
      }),
    );
    expect(d.outcome).toBe("failed");
    expect(d.retryable).toBe(true);
    expect(d.cause).toBe("facilitator_unreachable");
    expect(d.transaction).toBeNull();
  });

  it("submission_retryable with extra.retryable=false is not retryable", async () => {
    const d = await diagnose(
      exchange({
        facilitator: settle({
          errorReason: "settle_exact_stellar_transaction_submission_retryable",
          transaction: "",
          extra: { rpcStatus: "TRY_AGAIN_LATER", retryable: false },
        }),
      }),
    );
    expect(d.retryable).toBe(false);
  });

  it("submission_retryable with no extra at all is not retryable", async () => {
    const d = await diagnose(
      exchange({
        facilitator: settle({
          errorReason: "settle_exact_stellar_transaction_submission_retryable",
          transaction: "",
        }),
      }),
    );
    expect(d.retryable).toBe(false);
  });

  it("submission_failed is a rejection, not a transient refusal", async () => {
    const d = await diagnose(
      exchange({
        facilitator: settle({
          errorReason: "settle_exact_stellar_transaction_submission_failed",
          transaction: "",
        }),
      }),
    );
    expect(d.cause).toBe("facilitator_rejected");
    expect(d.retryable).toBe(false);
  });
});

describe("rule 4 — the client threw before contacting the facilitator", () => {
  it("payer trustline missing → no_trustline, account and role set", async () => {
    const d = await diagnose(
      exchange({
        clientException: clientException({ account: PAYER }),
        facilitator: null,
      }),
    );
    expect(d.cause).toBe("no_trustline");
    expect(d.outcome).toBe("failed");
    expect(d.retryable).toBe(false);
    expect(d.stage).toBe("sign");
    expect(d.evidence.account).toBe(PAYER);
    expect(d.evidence.accountRole).toBe("payer");
  });

  it("payee trustline missing → accountRole=payee", async () => {
    const d = await diagnose(
      exchange({
        clientException: clientException({ account: PAYEE }),
      }),
    );
    expect(d.cause).toBe("no_trustline");
    expect(d.evidence.account).toBe(PAYEE);
    expect(d.evidence.accountRole).toBe("payee");
  });

  it("insufficient balance → insufficient_balance, not retryable", async () => {
    const d = await diagnose(
      exchange({
        clientException: clientException({
          name: "InsufficientBalanceError",
          message: "resulting balance is not within the allowed range",
        }),
      }),
    );
    expect(d.cause).toBe("insufficient_balance");
    expect(d.retryable).toBe(false);
    expect(d.evidence.accountRole).toBe("payer");
  });

  it("the raw simulation cause string is kept in evidence", async () => {
    const d = await diagnose(
      exchange({
        clientException: clientException({ cause: "HostError: Error(Contract, #13)" }),
      }),
    );
    expect(d.evidence.simulationError).toBe("HostError: Error(Contract, #13)");
  });

  it("an unrecognised exception name → unknown, never no_trustline", async () => {
    const d = await diagnose(
      exchange({
        clientException: clientException({
          name: "SomethingElseError",
          message: "the client refused for a reason we have never seen",
          cause: null,
        }),
      }),
    );
    expect(d.cause).toBe("unknown");
    expect(d.cause).not.toBe("no_trustline");
    expect(d.retryable).toBe(false);
    expect(d.evidence.clientExceptionName).toBe("SomethingElseError");
    expect(d.evidence.clientExceptionMessage).toBe(
      "the client refused for a reason we have never seen",
    );
  });

  it("a spend-controls refusal → spend_cap_exceeded", async () => {
    // Text from @x402/core 2.34.0 client/index.js:721 (throw at 720).
    const d = await diagnose(
      exchange({
        clientException: clientException({
          name: "Error",
          message:
            "All payment requirements were rejected by spendControls.maxAmountPerPayment ($1). " +
            "Raise maxAmountPerPayment, set it to false to disable, set " +
            "allowedAssets[].maxAmountPerPayment for a per-asset atomic cap, or set " +
            "spendControls: false to disable all spend controls.",
          cause: null,
        }),
      }),
    );
    expect(d.cause).toBe("spend_cap_exceeded");
    expect(d.retryable).toBe(false);
    expect(d.outcome).toBe("failed");
  });

  it("regression: no input other than the two typed names yields no_trustline", async () => {
    // The two names @x402/stellar 2.34.0 types are TrustlineMissingError and
    // InsufficientBalanceError. Every other shape the client can throw is one of
    // unknown / spend_cap_exceeded — a missing trustline is never inferred.
    const shapes = [
      { name: "Error", message: "Invalid payment required header" },
      { name: "Error", message: "Payment creation aborted: no policy" },
      { name: "Error", message: "No client registered for scheme: exact and network: stellar" },
      { name: "Error", message: "Invalid money format: $abc" },
      { name: "SimulationFailedError", message: "Stellar simulation failed" },
      { name: "TypeError", message: "Cannot read properties of undefined" },
      { name: "", message: "" },
      {
        name: "Error",
        message:
          "All payment requirements were rejected by spendControls.allowedAssets[maxAmountPerPayment].",
      },
    ];
    for (const shape of shapes) {
      const d = await diagnose(
        exchange({ clientException: clientException({ ...shape, cause: null }) }),
      );
      expect(d.cause, `name=${shape.name} message=${shape.message}`).not.toBe("no_trustline");
      expect(d.cause).toBe(
        shape.message.includes("were rejected by spendControls") ? "spend_cap_exceeded" : "unknown",
      );
      expect(d.retryable).toBe(false);
    }

    // And the two typed names still map the way they always did.
    for (const [name, expected] of [
      ["TrustlineMissingError", "no_trustline"],
      ["InsufficientBalanceError", "insufficient_balance"],
    ] as const) {
      const d = await diagnose(
        exchange({ clientException: clientException({ name, cause: null }) }),
      );
      expect(d.cause).toBe(expected);
    }
  });
});

describe("rule 5 — simulation failure, disambiguated by probes only", () => {
  it("simulation_failed without probes → cause=unknown, no guess", async () => {
    const d = await diagnose(
      exchange({
        facilitator: verify({ invalidReason: "invalid_exact_stellar_payload_simulation_failed" }),
      }),
    );
    expect(d.cause).toBe("unknown");
    expect(d.retryable).toBe(false);
    expect(d.outcome).toBe("failed");
    expect(d.evidence.facilitatorReason).toBe("invalid_exact_stellar_payload_simulation_failed");
  });

  it("simulation_failed + payer without trustline → no_trustline", async () => {
    const d = await diagnose(
      exchange({
        facilitator: verify({ invalidReason: "invalid_exact_stellar_payload_simulation_failed" }),
        probeResults: probes({ payer: account({ trustlineExists: false }) }),
      }),
    );
    expect(d.cause).toBe("no_trustline");
    expect(d.evidence.accountRole).toBe("payer");
  });

  it("simulation_failed + payer balance below amount → insufficient_balance", async () => {
    const d = await diagnose(
      exchange({
        facilitator: verify({ invalidReason: "invalid_exact_stellar_payload_simulation_failed" }),
        probeResults: probes({ payer: account({ assetBalance: "1" }) }),
      }),
    );
    expect(d.cause).toBe("insufficient_balance");
    expect(d.evidence.assetBalance).toBe("1");
  });

  it("simulation_failed + payer account absent → account_not_found", async () => {
    const d = await diagnose(
      exchange({
        facilitator: verify({ invalidReason: "invalid_exact_stellar_payload_simulation_failed" }),
        probeResults: probes({ payer: account({ exists: false }) }),
      }),
    );
    expect(d.cause).toBe("account_not_found");
  });

  it("simulation_failed + payer with zero native balance → account_unfunded", async () => {
    const d = await diagnose(
      exchange({
        facilitator: verify({ invalidReason: "invalid_exact_stellar_payload_simulation_failed" }),
        probeResults: probes({ payer: account({ nativeBalance: "0" }) }),
      }),
    );
    expect(d.cause).toBe("account_unfunded");
  });

  it("simulation_failed + healthy payer but payee without trustline → no_trustline, payee", async () => {
    const d = await diagnose(
      exchange({
        facilitator: verify({ invalidReason: "invalid_exact_stellar_payload_simulation_failed" }),
        probeResults: probes({ payee: account({ trustlineExists: false }) }),
      }),
    );
    expect(d.cause).toBe("no_trustline");
    expect(d.evidence.account).toBe(PAYEE);
    expect(d.evidence.accountRole).toBe("payee");
  });

  it("simulation_failed + payer and payee both without a trustline → cause names the payer, evidence carries both", async () => {
    const d = await diagnose(
      exchange({
        facilitator: verify({ invalidReason: "invalid_exact_stellar_payload_simulation_failed" }),
        probeResults: probes({
          payer: account({ trustlineExists: false }),
          payee: account({ trustlineExists: false }),
        }),
      }),
    );
    expect(d.cause).toBe("no_trustline");
    // The transfer is blocked at the sender: pointing the agent at the payee
    // would be the wrong account.
    expect(d.evidence.account).toBe(PAYER);
    expect(d.evidence.accountRole).toBe("payer");
    // The payee's own finding is still visible, not dropped.
    expect(d.evidence.payeeAccount).toBe(PAYEE);
    expect(d.evidence.payeeTrustlineExists).toBe(false);
  });

  it("simulation_failed + payer has a trustline, payee does not → cause names the payee", async () => {
    const d = await diagnose(
      exchange({
        facilitator: verify({ invalidReason: "invalid_exact_stellar_payload_simulation_failed" }),
        probeResults: probes({ payee: account({ trustlineExists: false }) }),
      }),
    );
    expect(d.cause).toBe("no_trustline");
    expect(d.evidence.accountRole).toBe("payee");
    expect(d.evidence.payeeTrustlineExists).toBe(false);
  });

  it("simulation_failed + healthy probes → unknown, not a made-up cause", async () => {
    const d = await diagnose(
      exchange({
        facilitator: verify({ invalidReason: "invalid_exact_stellar_payload_simulation_failed" }),
        probeResults: probes({ payer: account() }),
      }),
    );
    expect(d.cause).toBe("unknown");
    expect(d.retryable).toBe(false);
  });
});

describe("rule 6 — recognised codes and the unknown fallback", () => {
  it("wrong_asset → asset_mismatch", async () => {
    const d = await diagnose(
      exchange({
        facilitator: verify({ invalidReason: "invalid_exact_stellar_payload_wrong_asset" }),
      }),
    );
    expect(d.cause).toBe("asset_mismatch");
  });

  it("wrong_amount → amount_mismatch", async () => {
    const d = await diagnose(
      exchange({
        facilitator: verify({ invalidReason: "invalid_exact_stellar_payload_wrong_amount" }),
      }),
    );
    expect(d.cause).toBe("amount_mismatch");
  });

  it("network_mismatch → network_mismatch", async () => {
    const d = await diagnose(
      exchange({ facilitator: verify({ invalidReason: "network_mismatch" }) }),
    );
    expect(d.cause).toBe("network_mismatch");
  });

  it("wrong_recipient → facilitator_rejected", async () => {
    const d = await diagnose(
      exchange({
        facilitator: verify({ invalidReason: "invalid_exact_stellar_payload_wrong_recipient" }),
      }),
    );
    expect(d.cause).toBe("facilitator_rejected");
    expect(d.retryable).toBe(false);
  });

  it("unknown code → cause=unknown and the raw code is preserved", async () => {
    const d = await diagnose(
      exchange({
        facilitator: settle({
          errorReason: "openzeppelin_some_future_reason",
          transaction: "",
        }),
      }),
    );
    expect(d.cause).toBe("unknown");
    expect(d.retryable).toBe(false);
    expect(d.evidence.facilitatorReason).toBe("openzeppelin_some_future_reason");
  });
});

describe("shapes that carry no code", () => {
  it("a transport failure → facilitator_unreachable and retryable", async () => {
    const d = await diagnose(
      exchange({ facilitatorTransportError: "connect ECONNREFUSED", facilitator: null }),
    );
    expect(d.cause).toBe("facilitator_unreachable");
    expect(d.retryable).toBe(true);
    expect(d.outcome).toBe("failed");
  });

  it("a 402 with no payment response header → payment_response_missing", async () => {
    const d = await diagnose(
      exchange({
        facilitator: null,
        http: {
          paymentRequired: true,
          paymentResponseHeaderPresent: false,
          paymentResponseHeaderName: null,
          status: 402,
        },
      }),
    );
    expect(d.cause).toBe("payment_response_missing");
    expect(d.retryable).toBe(false);
  });

  it("the v1 header name is recorded so the mix-up is visible", async () => {
    const d = await diagnose(
      exchange({
        facilitator: verify({ invalidReason: "invalid_exact_stellar_payload_wrong_asset" }),
        http: {
          paymentRequired: true,
          paymentResponseHeaderPresent: true,
          paymentResponseHeaderName: "X-PAYMENT-RESPONSE",
          status: 402,
        },
      }),
    );
    expect(d.evidence.paymentResponseHeaderName).toBe("X-PAYMENT-RESPONSE");
  });
});

describe("cause reachability", () => {
  const reached = new Set<string>();

  it("each reachable cause is produced by a fixture", async () => {
    const cases: Array<[string, Parameters<typeof diagnose>[0]]> = [
      [
        "account_not_found",
        exchange({
          facilitator: verify({ invalidReason: "invalid_exact_stellar_payload_simulation_failed" }),
          probeResults: probes({ payer: account({ exists: false }) }),
        }),
      ],
      [
        "account_unfunded",
        exchange({
          facilitator: verify({ invalidReason: "invalid_exact_stellar_payload_simulation_failed" }),
          probeResults: probes({ payer: account({ nativeBalance: "0" }) }),
        }),
      ],
      [
        "no_trustline",
        exchange({
          facilitator: verify({ invalidReason: "invalid_exact_stellar_payload_simulation_failed" }),
          probeResults: probes({ payer: account({ trustlineExists: false }) }),
        }),
      ],
      [
        "insufficient_balance",
        exchange({
          facilitator: verify({ invalidReason: "invalid_exact_stellar_payload_simulation_failed" }),
          probeResults: probes({ payer: account({ assetBalance: "1" }) }),
        }),
      ],
      [
        "asset_mismatch",
        exchange({
          facilitator: verify({ invalidReason: "invalid_exact_stellar_payload_wrong_asset" }),
        }),
      ],
      [
        "network_mismatch",
        exchange({ facilitator: verify({ invalidReason: "network_mismatch" }) }),
      ],
      [
        "amount_mismatch",
        exchange({
          facilitator: verify({ invalidReason: "invalid_exact_stellar_payload_wrong_amount" }),
        }),
      ],
      [
        "payment_response_missing",
        exchange({
          facilitator: null,
          http: {
            paymentRequired: true,
            paymentResponseHeaderPresent: false,
            paymentResponseHeaderName: null,
            status: 402,
          },
        }),
      ],
      [
        "facilitator_rejected",
        exchange({ facilitator: verify({ invalidReason: "invalid_x402_version" }) }),
      ],
      ["facilitator_unreachable", exchange({ facilitatorTransportError: "timeout" })],
      [
        "settlement_pending",
        exchange({
          facilitator: settle({
            errorReason: "settle_exact_stellar_transaction_failed",
            transaction: HASH,
          }),
        }),
      ],
      [
        "spend_cap_exceeded",
        exchange({
          clientException: clientException({
            name: "Error",
            message:
              "All payment requirements were rejected by spendControls.maxAmountPerPayment ($1).",
            cause: null,
          }),
          facilitator: null,
        }),
      ],
      [
        "unknown",
        exchange({ facilitator: settle({ errorReason: "not_a_code_we_know", transaction: "" }) }),
      ],
    ];

    for (const [cause, input] of cases) {
      const d = await diagnose(input);
      expect(d.cause).toBe(cause);
      if (d.cause !== null) {
        reached.add(d.cause);
      }
    }
    expect(reached.size).toBe(13);

    // The two successes: no cause, because the closed set has no member for a
    // payment that went through (docs/SDK_NOTES.md 7).
    const contradicted = await diagnose(
      exchange({
        facilitator: settle({
          errorReason: "settle_exact_stellar_transaction_failed",
          transaction: HASH,
        }),
        resolution: resolution({ resolved: true, resolvedBy: "ledger", ledgerOutcome: "success" }),
      }),
    );
    expect(contradicted.outcome).toBe("ok");
    expect(contradicted.cause).toBeNull();
    expect(contradicted.evidence.facilitatorContradictedLedger).toBe(true);

    const clean = await diagnose(
      exchange({ facilitator: settle({ success: true, transaction: "" }) }),
    );
    expect(clean.outcome).toBe("ok");
    expect(clean.cause).toBeNull();
    expect(clean.evidence.facilitatorContradictedLedger).toBe(false);
  });

  it("two spec causes have no signature in 2.34.0 and no rule reaches them", () => {
    // auth_entry_expired and auth_entry_mismatch exist in the spec's closed set,
    // so they have table rows. @x402/stellar 2.34.0 emits no reason string that
    // maps to either (docs/SDK_NOTES.md 12 and 14), so no input fixture can
    // produce them. This test records the absence rather than inventing a code
    // that would never arrive.
    //
    // spend_cap_exceeded used to be in this list; it is reachable now that the
    // client-side spend-controls refusal is mapped (docs/SDK_NOTES.md 13), so it
    // has a fixture above instead.
    const unreachable = ["auth_entry_expired", "auth_entry_mismatch"];
    for (const cause of unreachable) {
      expect(reached.has(cause)).toBe(false);
    }
  });
});

describe("stroops stay strings", () => {
  it("no amount in the evidence becomes a number", async () => {
    const d = await diagnose(
      exchange({
        facilitator: verify({ invalidReason: "invalid_exact_stellar_payload_simulation_failed" }),
        probeResults: probes({ payer: account({ assetBalance: "9000000" }) }),
      }),
    );
    expect(typeof d.evidence.assetBalance).toBe("string");
    expect(typeof d.evidence.requestedAmount).toBe("string");
    expect(d.evidence.requestedAmount).toBe("1000000");
    expect(d.evidence.assetBalance).toBe("9000000");
  });

  it("a balance one stroop below the amount is insufficient, on digit strings", async () => {
    const d = await diagnose(
      exchange({
        requirements: requirements({ amount: "9007199254740993" }),
        facilitator: verify({ invalidReason: "invalid_exact_stellar_payload_simulation_failed" }),
        probeResults: probes({
          payer: account({ assetBalance: "9007199254740992" }),
        }),
      }),
    );
    // 9007199254740993 is past Number.MAX_SAFE_INTEGER: as floats the two would
    // compare equal and the test would pass for the wrong reason.
    expect(d.cause).toBe("insufficient_balance");
  });
});

describe("explorer link", () => {
  it("is set for a broadcast hash on testnet", async () => {
    const d = await diagnose(
      exchange({
        facilitator: settle({
          errorReason: "settle_exact_stellar_transaction_failed",
          transaction: HASH,
        }),
      }),
    );
    expect(d.explorerUrl).toBe(`https://stellar.expert/explorer/testnet/tx/${HASH}`);
  });

  it("is null when nothing was broadcast", async () => {
    const d = await diagnose(
      exchange({
        facilitator: settle({ errorReason: "unexpected_settle_error", transaction: "" }),
      }),
    );
    expect(d.transaction).toBeNull();
    expect(d.explorerUrl).toBeNull();
  });
});

describe("assets", () => {
  it("evidence keeps the asset the 402 asked for", async () => {
    const d = await diagnose(exchange({ facilitator: settle({ success: true, transaction: "" }) }));
    expect(d.evidence.requestedAsset).toEqual({ code: "USDC", issuer: ASSET });
  });
});

describe("probes that throw — an indeterminate read is never a cause", () => {
  it("a failing account read leaves the conclusion at unknown, not no_trustline", async () => {
    const d = await diagnose(
      exchange({
        facilitator: verify({ invalidReason: "invalid_exact_stellar_payload_simulation_failed" }),
        probes: {
          readAccount: () => Promise.reject(new Error("getLedgerEntries timed out after 3000 ms")),
          readTransaction: () => Promise.resolve(tx("success")),
        },
      }),
    );
    expect(d.cause).toBe("unknown");
    expect(d.retryable).toBe(false);
    expect(d.evidence.simulationError).toContain("timed out");
    expect(d.condition).toContain("trustline");
  });

  it("one failing read does not stop the other account's snapshot from landing", async () => {
    const d = await diagnose(
      exchange({
        facilitator: verify({ invalidReason: "invalid_exact_stellar_payload_simulation_failed" }),
        probes: {
          readAccount: ({ account: requested }) =>
            requested === PAYEE
              ? Promise.resolve(account({ trustlineExists: false }))
              : Promise.reject(new Error("HTTP 500 from getLedgerEntries")),
          readTransaction: () => Promise.resolve(tx("success")),
        },
      }),
    );
    expect(d.cause).toBe("no_trustline");
    expect(d.evidence.accountRole).toBe("payee");
    expect(d.evidence.simulationError).toContain("HTTP 500");
  });

  it("a failing transaction read keeps the hash pending rather than calling it failed", async () => {
    const d = await diagnose(
      exchange({
        facilitator: settle({
          errorReason: "settle_exact_stellar_transaction_failed",
          transaction: HASH,
        }),
        probes: {
          readAccount: () => Promise.resolve(account()),
          readTransaction: () => Promise.reject(new Error("getTransaction timed out")),
        },
      }),
    );
    expect(d.outcome).toBe("settlement_pending");
    expect(d.retryable).toBe(false);
    expect(d.evidence.simulationError).toContain("timed out");
  });
});
