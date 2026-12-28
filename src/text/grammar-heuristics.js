import { defaultSettings } from '../settings/config.js';
import { normaliseWhitespace, splitIntoSentences, tokeniseWords } from '../shared/text-utils.js';

function buildFinding(code, severity, position, message) {
  return { code, severity, position, message };
}

export function summariseFindings(findings) {
  const warnings = findings.filter((finding) => finding.severity === 'warning').length;
  return { total: findings.length, warnings, info: findings.length - warnings };
}

export function analyseGrammar(text, settings = defaultSettings) {
  const raw = String(text ?? '');
  const findings = [];
  const doubleSpaceIndex = raw.search(/ {2,}/);
  if (doubleSpaceIndex >= 0) {
    findings.push(buildFinding('double-space', 'info', doubleSpaceIndex, 'The text holds a run of two or more spaces.'));
  }
  const source = normaliseWhitespace(raw);
  if (source.length === 0) {
    findings.push(buildFinding('empty-text', 'warning', 0, 'The transcript holds no words.'));
    return { findings, summary: summariseFindings(findings) };
  }
  const sentences = splitIntoSentences(source);
  for (const sentence of sentences) {
    const wordCount = tokeniseWords(sentence.text).length;
    const lastCharacter = sentence.text.slice(-1);
    if (!'.!?'.includes(lastCharacter)) {
      findings.push(buildFinding('missing-terminal-punctuation', 'warning', sentence.startIndex, `The sentence at position ${sentence.startIndex} does not end with a full stop, a question mark, or an exclamation mark.`));
    }
    if (/^[a-z]/.test(sentence.text)) {
      findings.push(buildFinding('lowercase-start', 'info', sentence.startIndex, `The sentence at position ${sentence.startIndex} starts with a lower case letter.`));
    }
    if (wordCount > settings.grammar.maxSentenceWords) {
      findings.push(buildFinding('long-sentence', 'info', sentence.startIndex, `The sentence at position ${sentence.startIndex} holds ${wordCount} words, above the limit of ${settings.grammar.maxSentenceWords}.`));
    }
  }
  const words = tokeniseWords(source);
  for (let index = 1; index < words.length; index += 1) {
    if (words[index].value.toLowerCase() === words[index - 1].value.toLowerCase()) {
      findings.push(buildFinding('repeated-word', 'warning', words[index].index, `The word ${words[index].value} appears twice in a row.`));
    }
  }
  findings.sort((left, right) => left.position - right.position || left.code.localeCompare(right.code));
  return { findings, summary: summariseFindings(findings) };
}

export function listFindingCodes(analysis) {
  return [...new Set(analysis.findings.map((finding) => finding.code))];
}
