/**
 * Integer stroop arithmetic without ever leaving string-land.
 *
 * Every amount in this repository is a stroop integer string (7 decimal places).
 * `number` cannot represent all of them exactly, so no amount is ever converted
 * to a JS number: comparison runs on the digit strings directly.
 */

const DIGITS = /^[0-9]+$/;

/**
 * Reports whether a string is a plain non-negative integer.
 *
 * @param value - Candidate stroop string.
 * @returns True when the string is one or more ASCII digits and nothing else.
 * Does not accept signs, decimal points, exponents or whitespace.
 */
export function isStroopString(value: string): boolean {
  return DIGITS.test(value);
}

/**
 * Compares two stroop strings numerically.
 *
 * @param a - First stroop integer string.
 * @param b - Second stroop integer string.
 * @returns -1 when `a < b`, 0 when equal, 1 when `a > b`, and null when either
 * input is not an integer string, so a caller can treat an unreadable balance
 * as "no finding" instead of as a fact.
 */
export function compareStroops(a: string, b: string): -1 | 0 | 1 | null {
  if (!isStroopString(a) || !isStroopString(b)) {
    return null;
  }
  const x = a.replace(/^0+(?=\d)/, "");
  const y = b.replace(/^0+(?=\d)/, "");
  if (x.length !== y.length) {
    return x.length < y.length ? -1 : 1;
  }
  if (x === y) {
    return 0;
  }
  return x < y ? -1 : 1;
}
