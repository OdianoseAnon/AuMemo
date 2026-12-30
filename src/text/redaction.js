import { AppError } from '../shared/app-error.js';
import { defaultSettings } from '../settings/config.js';

// The redaction step replaces each configured pattern in the words of a note
// with a plain phrase, so a mail address, a phone number, or a long number never
// leaves the worker inside a transcript. The patterns come from the settings
// layer, and the counts travel with the record so a reader sees what changed.

export function compileRedactionPatterns(settings = defaultSettings) {
  const configured = settings.redaction?.patterns ?? [];
  return configured.map((entry) => {
    const placeholder = entry.placeholder ?? settings.redaction.placeholder;
    let expression;
    try {
      expression = new RegExp(entry.expression, 'gu');
    } catch {
      throw new AppError('redaction.pattern-invalid', `The redaction pattern ${entry.id} is not a valid expression.`, {
        pattern: entry.id,
      });
    }
    return { id: entry.id, placeholder, expression };
  });
}

export function redactText(text, settings = defaultSettings) {
  const source = String(text ?? '');
  const patternIds = [];
  let appliedCount = 0;
  let result = source;
  for (const pattern of compileRedactionPatterns(settings)) {
    result = result.replace(pattern.expression, () => {
      appliedCount += 1;
      if (!patternIds.includes(pattern.id)) patternIds.push(pattern.id);
      return pattern.placeholder;
    });
  }
  return Object.freeze({
    text: result,
    appliedCount,
    patternIds,
    summary: Object.freeze({ appliedCount, patternIds: Object.freeze([...patternIds]) }),
  });
}

export function redactSegments(segments, settings = defaultSettings) {
  const patternIds = new Set();
  const redacted = (segments ?? []).map((segment) => {
    const result = redactText(segment.text, settings);
    for (const id of result.patternIds) patternIds.add(id);
    return { ...segment, text: result.text };
  });
  return { segments: redacted, patternIds: [...patternIds] };
}
