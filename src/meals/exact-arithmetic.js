import { AppError } from '../shared/app-error.js';

export const scaleFactor = 1000;

function assertSafeInteger(value, code, label) {
  if (!Number.isSafeInteger(value)) {
    throw new AppError(code, `The ${label} value ${String(value)} is not a whole scaled number.`, { value: String(value) });
  }
  return value;
}

export function roundHalfUpDivide(numerator, denominator) {
  const top = BigInt(numerator);
  const bottom = BigInt(denominator);
  if (bottom === 0n) {
    throw new AppError('arithmetic.divide-by-zero', 'A division by zero was requested.');
  }
  const negative = (top < 0n) !== (bottom < 0n);
  const absTop = top < 0n ? -top : top;
  const absBottom = bottom < 0n ? -bottom : bottom;
  const quotient = absTop / absBottom;
  const remainder = absTop % absBottom;
  const rounded = remainder * 2n >= absBottom ? quotient + 1n : quotient;
  const result = Number(rounded);
  return negative ? -result : result;
}

export function toScaled(value) {
  const numeric = typeof value === 'string' ? Number(value) : value;
  if (typeof numeric !== 'number' || !Number.isFinite(numeric)) {
    throw new AppError('arithmetic.value-invalid', `The value ${String(value)} is not a finite number.`, { value: String(value) });
  }
  const magnitude = Math.round(Math.abs(numeric) * scaleFactor);
  return numeric < 0 ? -magnitude : magnitude;
}

export function fromScaled(scaled) {
  assertSafeInteger(scaled, 'arithmetic.scaled-invalid', 'scaled');
  return scaled / scaleFactor;
}

export function formatScaled(scaled, decimals = 2) {
  return fromScaled(scaled).toFixed(decimals);
}

export function addScaled(...values) {
  return values.reduce((total, value) => {
    assertSafeInteger(value, 'arithmetic.scaled-invalid', 'scaled');
    const sum = total + value;
    if (!Number.isSafeInteger(sum)) {
      throw new AppError('arithmetic.overflow', 'The scaled sum left the safe integer range.');
    }
    return sum;
  }, 0);
}

export function sumScaled(values) {
  return addScaled(...values);
}

export function subtractScaled(left, right) {
  return addScaled(left, -assertSafeInteger(right, 'arithmetic.scaled-invalid', 'scaled'));
}

export function multiplyScaled(left, right) {
  assertSafeInteger(left, 'arithmetic.scaled-invalid', 'scaled');
  assertSafeInteger(right, 'arithmetic.scaled-invalid', 'scaled');
  return roundHalfUpDivide(BigInt(left) * BigInt(right), BigInt(scaleFactor));
}

export function divideScaled(left, right) {
  assertSafeInteger(left, 'arithmetic.scaled-invalid', 'scaled');
  assertSafeInteger(right, 'arithmetic.scaled-invalid', 'scaled');
  return roundHalfUpDivide(BigInt(left) * BigInt(scaleFactor), BigInt(right));
}
