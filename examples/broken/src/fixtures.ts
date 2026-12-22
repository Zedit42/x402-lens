/**
 * Reading and writing the captured scenarios.
 *
 * A fixture is a recorded fact: what the client threw, what the facilitator
 * answered, and the requirements the payment was for. It never contains a
 * signature, a seed, or a signed envelope — the capture writes only the fields
 * listed here.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type {
  ClientExceptionInput,
  Exchange,
  FacilitatorReplyInput,
  SettlementResolution,
} from "@x402-lens/core";

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE_DIR = join(here, "..", "fixtures");

/** The requirements a scenario paid against. */
export interface ScenarioRequirements {
  amount: string;
  asset: string;
  assetCode: string;
  payTo: string;
  network: string;
  payer: string | null;
}

/** One captured scenario, as stored in `fixtures/*.json`. */
export interface ScenarioFixture {
  /** Which scenario this is, e.g. `missing-trustline`. See {@link SCENARIOS}. */
  scenario: string;
  /** One sentence a reader can check against the file. */
  summary: string;
  /** Where the capture ran, or how an arranged scenario was assembled. */
  source: "testnet" | "stub-facilitator" | "stub-resource-server" | "arranged-ledger-lookup";
  /** ISO 8601, when the capture was taken. */
  capturedAt: string;
  /** Ledger the testnet was on, when it was a testnet capture. */
  ledger: number | null;
  /** The client exception, when this scenario failed before signing. */
  clientException: ClientExceptionInput | null;
  /** The facilitator reply, when the facilitator was reached. */
  facilitator: FacilitatorReplyInput | null;
  /** Whether a receipt header arrived on the resource server's response. */
  paymentResponseHeaderPresent: boolean;
  /** The header name that arrived, if any. */
  paymentResponseHeaderName: string | null;
  /** The requirements that were paid against. */
  requirements: ScenarioRequirements;
  /** Whether this scenario was produced against the real testnet. */
  realTestnet: boolean;
  /**
   * A settlement resolution the caller already computed against the ledger.
   *
   * Present only for the arranged scenario whose whole point is that the ledger
   * was read: the facilitator's reply says the settlement failed, and this says
   * what the ledger recorded for the same hash.
   */
  resolution?: SettlementResolution | null;
}

/** Reads one scenario fixture by name. */
export function readFixture(scenario: string): ScenarioFixture {
  const path = join(FIXTURE_DIR, `${scenario}.json`);
  return JSON.parse(readFileSync(path, "utf8")) as ScenarioFixture;
}

/** Writes one scenario fixture, fields only, pretty-printed. */
export function writeFixture(scenario: string, value: ScenarioFixture): void {
  writeFileSync(
    join(FIXTURE_DIR, `${scenario}.json`),
    `${JSON.stringify(value, null, 2)}\n`,
    "utf8",
  );
}

/**
 * The scenarios, in the order the demo runs them.
 *
 * The first three are one per failure the spec asks the demo to show. The
 * fourth is the case this tool exists for: the facilitator reported a failure
 * and the ledger disagrees. It comes last because it is the payoff, and it is
 * the only one whose settlement was reconciled against a real ledger.
 */
export const SCENARIOS = [
  "missing-trustline",
  "insufficient-balance",
  "no-payment-response",
  "ledger-success-facilitator-failed",
] as const;

/** One of the scenario names above. */
export type Scenario = (typeof SCENARIOS)[number];

/** The scenarios whose fixture records a real ledger reconciliation. */
export const RECONCILED_SCENARIO: Scenario = "ledger-success-facilitator-failed";

/**
 * Turns a fixture into the Exchange the engine diagnoses.
 *
 * The traceId is the fixture's scenario name: a captured scenario is not a
 * payment attempt with an identity of its own, it is a recording of one, and
 * keying it by scenario keeps repeated runs of the demo in one place.
 */
export function exchangeFromFixture(fixture: ScenarioFixture): Exchange {
  return {
    traceId: `x402:example-${fixture.scenario}`,
    stageReached: fixture.facilitator === null ? "sign" : "deliver",
    requirements: {
      amount: fixture.requirements.amount,
      assetCode: fixture.requirements.assetCode,
      asset: fixture.requirements.asset,
      payTo: fixture.requirements.payTo,
      network: fixture.requirements.network,
      payer: fixture.requirements.payer,
    },
    http: {
      paymentRequired: true,
      paymentResponseHeaderPresent: fixture.paymentResponseHeaderPresent,
      paymentResponseHeaderName: fixture.paymentResponseHeaderName,
      status: fixture.paymentResponseHeaderPresent ? 200 : 402,
    },
    clientException: fixture.clientException,
    facilitator: fixture.facilitator,
    probes: null,
    facilitatorTransportError: null,
    settlementWindow: null,
    capturedAt: fixture.capturedAt,
    resolution: fixture.resolution ?? null,
  };
}
