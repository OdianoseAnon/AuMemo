import { defaultSettings } from '../settings/config.js';
import { toDateOnly } from '../shared/time.js';

export function interpolateTemplate(template, values) {
  return String(template ?? '').replace(/\{([a-z]+)\}/g, (match, key) => (key in values ? String(values[key]) : match));
}

export function buildHabitPrompts(subject, settings = defaultSettings) {
  const values = {
    title: subject.title ?? 'this note',
    date: toDateOnly(subject.createdAt ?? new Date()),
  };
  return settings.habit.promptTemplates.map((entry) => Object.freeze({
    id: entry.id,
    cadence: entry.cadence,
    text: interpolateTemplate(entry.template, values),
    source: 'record',
  }));
}
