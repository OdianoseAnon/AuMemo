export function normaliseWhitespace(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

export function tokeniseWords(text) {
  const source = String(text ?? '');
  const tokens = [];
  const pattern = /[A-Za-z0-9']+(?:\.[0-9]+)?/g;
  let match = pattern.exec(source);
  while (match !== null) {
    tokens.push({ value: match[0], index: match.index });
    match = pattern.exec(source);
  }
  return tokens;
}

export function splitIntoSentences(text) {
  const source = String(text ?? '');
  const sentences = [];
  const pattern = /[^.!?]+[.!?]*/g;
  let match = pattern.exec(source);
  while (match !== null) {
    const value = match[0].trim();
    if (value.length > 0) {
      sentences.push({ text: value, startIndex: match.index, endIndex: match.index + match[0].length });
    }
    match = pattern.exec(source);
  }
  return sentences;
}

export function capitaliseFirstLetter(text) {
  const source = String(text ?? '');
  if (source.length === 0) return source;
  return source[0].toUpperCase() + source.slice(1);
}
