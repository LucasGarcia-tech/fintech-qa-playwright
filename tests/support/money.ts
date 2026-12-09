/**
 * Money helpers used by the tests as an independent oracle.
 * All amounts are handled in integer minor units (cents) to avoid
 * floating-point errors, the same way payment systems do.
 */

/** Parses a label such as "Item total: $29.99" or "$7.99" into cents. */
export function parseCents(label: string): number {
  const match = label.match(/\$(\d+(?:,\d{3})*)\.(\d{2})/);
  if (!match) throw new Error(`No dollar amount found in "${label}"`);
  return Number(match[1].replaceAll(',', '')) * 100 + Number(match[2]);
}

/** Round half up to the nearest integer (commercial rounding). */
export function roundHalfUp(value: number): number {
  return Math.floor(value + 0.5 + 1e-9);
}

/** Round half to even (banker's rounding). */
export function roundHalfEven(value: number): number {
  const floor = Math.floor(value);
  const diff = value - floor;
  const EPS = 1e-9;
  if (diff > 0.5 + EPS) return floor + 1;
  if (diff < 0.5 - EPS) return floor;
  return floor % 2 === 0 ? floor : floor + 1;
}

export function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
