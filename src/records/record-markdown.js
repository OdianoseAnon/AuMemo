function describeMilliseconds(value) {
  return value === null || value === undefined ? 'unknown' : `${value} milliseconds`;
}

function describeNumber(value, unit) {
  return value === null || value === undefined ? 'unknown' : `${value} ${unit}`;
}

function describeCount(value, unit) {
  if (value === null || value === undefined) return 'unknown';
  return `${value} ${value === 1 ? unit : `${unit}s`}`;
}

export function renderRecordMarkdown(record) {
  const lines = [];
  lines.push(`# ${record.title}`, '');
  lines.push(record.preface, '');
  lines.push('## Transcript', '');
  lines.push(record.transcript.text, '');
  lines.push('## Grammar notes', '');
  if (record.grammar.findings.length === 0) {
    lines.push('No grammar notes were raised.');
  } else {
    for (const finding of record.grammar.findings) {
      lines.push(`- ${finding.severity}: ${finding.message}`);
    }
  }
  lines.push('', '## Habit prompts', '');
  for (const prompt of record.habitPrompts) {
    lines.push(`- ${prompt.text} This prompt is checked ${prompt.cadence}.`);
  }
  lines.push('', '## Timeline', '');
  for (const event of record.events) {
    lines.push(`- ${event.at}: ${event.type}`);
  }
  lines.push('', '## Recording', '');
  lines.push(`- File: ${record.audio.filePath}`);
  lines.push(`- Format: ${record.audio.format}`);
  lines.push(`- Duration: ${describeMilliseconds(record.audio.durationMs)}`);
  lines.push(`- Sample rate: ${describeNumber(record.audio.sampleRateHz, 'hertz')}`);
  lines.push(`- Channels: ${describeCount(record.audio.channelCount, 'channel')}`);
  if (record.audio.digest) lines.push(`- Digest: ${record.audio.digest}`);
  if (record.audio.windowCount !== null && record.audio.windowCount !== undefined) {
    lines.push(`- Windows: ${describeCount(record.audio.windowCount, 'window')}`);
  }
  if (record.transcript?.redaction?.appliedCount) {
    lines.push(`- Redacted phrases: ${record.transcript.redaction.appliedCount}`);
  }
  lines.push('', `Record id: ${record.id}`, '');
  lines.push(`Export format version: ${record.schemaVersion}`);
  return `${lines.join('\n')}\n`;
}

export function summariseRecord(record) {
  return {
    id: record.id,
    title: record.title,
    createdAt: record.createdAt,
    wordCount: record.transcript.text.split(/\s+/).filter((word) => word.length > 0).length,
    findingCount: record.grammar.summary.total,
    habitPromptCount: record.habitPrompts.length,
    eventCount: record.events.length,
  };
}
