import { AppError } from './app-error.js';

export function toDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new AppError('time.invalid', `The value ${String(value)} is not a time.`, { value: String(value) });
  }
  return date;
}

export function toIsoTime(value) {
  return toDate(value).toISOString();
}

export function toDateOnly(value) {
  return toIsoTime(value).slice(0, 10);
}

export function formatStamp(value) {
  return toIsoTime(value).replace(/[:.]/g, '-');
}
