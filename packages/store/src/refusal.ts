/**
 * The seed gate on the write path.
 *
 * A diagnosis can carry strings that came from a caller, and a caller can put a
 * Stellar secret seed in one of them by accident. Every write therefore scans
 * the record first and refuses it outright when a checksum-valid seed appears.
 *
 * The refusal names the field and never the value, and the value is not logged,
 * not stored and not echoed: the only thing that leaves this module is a path.
 */

import { findSeedPaths } from "@x402-lens/core";

/** Why a write was refused. Carries paths, never values. */
export class SeedRefusalError extends Error {
  /** Dotted paths of the offending fields. */
  readonly fields: string[];

  constructor(fields: string[]) {
    super(
      `refused: a Stellar secret seed was found in ${fields.join(", ")}; the record was not written`,
    );
    this.name = "SeedRefusalError";
    this.fields = fields;
  }
}

/**
 * Scans a record and throws when it carries a Stellar secret seed.
 *
 * @param value - The diagnosis about to be written.
 * @throws SeedRefusalError when a seed is found anywhere in the record.
 */
export function assertNoSeed(value: unknown): void {
  const findings = findSeedPaths(value);
  if (findings.length > 0) {
    throw new SeedRefusalError(findings.map((finding) => finding.path));
  }
}
