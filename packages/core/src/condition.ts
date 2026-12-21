/**
 * Shape guard for `Diagnosis.condition`.
 *
 * The contract says a condition states what must be true, not what to run. That
 * rule is easy to violate by accident when writing cause templates, so it is
 * checked here rather than trusted to review.
 *
 * This guard does not prove a sentence is good English. It only catches the two
 * shapes that break the constraint in practice: a sentence that opens with an
 * imperative verb, and a sentence that carries something shaped like a command
 * or a line of code.
 */

/** Verbs that turn a statement of fact into an instruction when they lead it. */
const IMPERATIVE_OPENERS = [
  "run",
  "call",
  "execute",
  "create",
  "add",
  "change",
  "set",
  "fund",
  "send",
  "submit",
  "sign",
  "install",
  "use",
  "try",
  "do",
  "make",
  "enable",
  "increase",
  "top up",
  "topup",
];

/** Patterns that indicate the text carries code or a command line. */
const CODE_PATTERNS: readonly RegExp[] = [
  /```/, // fenced block
  /`[^`]+`/, // inline code span
  /\$\s+\S/, // shell prompt
  /--[a-z][a-z-]+/, // long flag
  /\b(?:npm|pnpm|yarn|curl|stellar|node)\s+\S/, // CLI invocation
  /=>/, // arrow function
  /[{};]\s*$/, // code punctuation at end
];

/**
 * Reports whether a string is shaped like a condition rather than an instruction.
 *
 * @param text - The candidate `condition` string.
 * @returns True when the text is non-empty, does not open with an imperative
 * verb, and carries no code-shaped fragment. False otherwise.
 *
 * This function does not check spelling, grammar or factual accuracy, and it is
 * not a security boundary: it is a lint on our own generated prose.
 */
export function isConditionShaped(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return false;
  }

  const lower = trimmed.toLowerCase();
  for (const verb of IMPERATIVE_OPENERS) {
    // Match the verb as a whole leading word, so "Runs" and "Settings" do not hit.
    if (lower === verb || lower.startsWith(`${verb} `) || lower.startsWith(`${verb},`)) {
      return false;
    }
  }

  for (const pattern of CODE_PATTERNS) {
    if (pattern.test(trimmed)) {
      return false;
    }
  }

  return true;
}

/**
 * Lists the reasons a string failed the condition shape check.
 *
 * @param text - The candidate `condition` string.
 * @returns One human-readable reason per violation. Empty when the text passes.
 *
 * Intended for test failure messages and for debugging generated templates. It
 * does not throw and does not mutate anything.
 */
export function conditionShapeViolations(text: string): string[] {
  const violations: string[] = [];
  const trimmed = text.trim();

  if (trimmed.length === 0) {
    violations.push("condition is empty");
    return violations;
  }

  const lower = trimmed.toLowerCase();
  for (const verb of IMPERATIVE_OPENERS) {
    if (lower === verb || lower.startsWith(`${verb} `) || lower.startsWith(`${verb},`)) {
      violations.push(`opens with imperative verb "${verb}"`);
    }
  }

  for (const pattern of CODE_PATTERNS) {
    if (pattern.test(trimmed)) {
      violations.push(`matches code-shaped pattern ${String(pattern)}`);
    }
  }

  return violations;
}
