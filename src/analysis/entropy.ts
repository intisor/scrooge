/**
 * Coercion and dummy-data detector.
 *
 * A "coerced" value is one a tired human types only to get past a validation
 * wall ("0000", "asdf", "1234", "aaaa"). False-positive guards keep real short
 * names ("Ada", "John") and real round numbers ("5000", "10000") clean.
 */

export interface CoercionClassification {
  coerced: boolean;
  entropy: number;
  reason: string;
}

const QWERTY_ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];

export function shannonEntropy(input: string): number {
  const s = (input ?? "").trim().toLowerCase();
  if (s.length === 0) return 0;

  const counts = new Map<string, number>();
  for (const ch of s) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }

  let entropy = 0;
  for (const count of counts.values()) {
    const p = count / s.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

export function isSequentialKeyboardOrDigit(input: string): boolean {
  const s = (input ?? "").trim().toLowerCase();
  if (s.length < 4) return false;

  if (/^\d+$/.test(s)) {
    let ascending = true;
    let descending = true;
    for (let i = 1; i < s.length; i++) {
      const prev = Number(s[i - 1]);
      const curr = Number(s[i]);
      if (curr - prev !== 1) ascending = false;
      if (prev - curr !== 1) descending = false;
    }
    if (ascending || descending) return true;
  }

  for (const row of QWERTY_ROWS) {
    if (s.length <= row.length) {
      const reversedRow = [...row].reverse().join("");
      if (row.includes(s) || reversedRow.includes(s)) return true;
    }
  }

  return false;
}

export function classifyCoercion(input: string, priorValidationError: boolean): CoercionClassification {
  const raw = input ?? "";
  const s = raw.trim().toLowerCase();
  const entropy = shannonEntropy(raw);

  if (s.length === 0) {
    return { coerced: false, entropy, reason: "Empty input is not classified as coercion." };
  }

  // Repeated single character of length >= 3: "0000", "aaaa", "..."
  if (s.length >= 3 && /^(.)\1+$/s.test(s)) {
    return { coerced: true, entropy, reason: `Repeated single character "${s[0]}" with entropy ${entropy.toFixed(2)}.` };
  }

  if (isSequentialKeyboardOrDigit(s)) {
    return { coerced: true, entropy, reason: `Sequential keyboard or digit walk "${s}" detected.` };
  }

  if (priorValidationError && entropy < 1.0 && s.length >= 3) {
    return {
      coerced: true,
      entropy,
      reason: `Low-entropy value "${s}" (entropy ${entropy.toFixed(2)}) submitted after a validation error.`
    };
  }

  return { coerced: false, entropy, reason: `Value "${s}" looks intentional (entropy ${entropy.toFixed(2)}).` };
}
