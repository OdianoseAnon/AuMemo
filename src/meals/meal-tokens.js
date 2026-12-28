import { tokeniseWords } from '../shared/text-utils.js';
import { toScaled } from './exact-arithmetic.js';
import { resolveUnitWord } from './unit-conversion.js';

const numberWords = Object.freeze({
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
});

const scaleWords = Object.freeze({ hundred: 100 });

const fractionWords = Object.freeze({
  half: [1, 2], halves: [1, 2], quarter: [1, 4], quarters: [1, 4], third: [1, 3], thirds: [1, 3],
});

const articleWords = new Set(['a', 'an', 'some', 'the', 'my']);
const connectorWords = new Set(['a', 'an', 'some', 'the', 'my', 'of', 'plus', 'with']);
const separatorPattern = /[,;]|\band\b|\bplus\b|\bwith\b/;

function isNumericLiteral(token) {
  return /^[0-9]+(\.[0-9]+)?$/.test(token);
}

function isQuantityToken(token) {
  return isNumericLiteral(token) || token in numberWords || token in scaleWords || token in fractionWords;
}

export function splitMealPhrases(text) {
  return String(text ?? '')
    .toLowerCase()
    .split(separatorPattern)
    .map((phrase) => phrase.replace(/^[\s.]+|[\s.]+$/g, ''))
    .filter((phrase) => phrase.length > 0);
}

export function singulariseWord(word) {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && (word.endsWith('ses') || word.endsWith('xes') || word.endsWith('ches') || word.endsWith('shes'))) {
    return word.slice(0, -2);
  }
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

export function parseQuantity(tokens) {
  let index = 0;
  if (tokens.length > 1 && articleWords.has(tokens[0]) && isQuantityToken(tokens[1])) {
    index = 1;
  }
  let total = 0;
  let fraction = null;
  let consumed = index;
  let sawQuantity = false;
  for (let position = index; position < tokens.length; position += 1) {
    const token = tokens[position];
    const next = tokens[position + 1];
    if (isNumericLiteral(token)) {
      total += Number(token);
    } else if (token in numberWords) {
      total += numberWords[token];
    } else if (token in scaleWords) {
      total = (total === 0 ? 1 : total) * scaleWords[token];
    } else if (token in fractionWords && fraction === null) {
      fraction = fractionWords[token];
    } else if (token === 'and' && sawQuantity && fraction === null && next !== undefined && (next === 'a' || next in fractionWords)) {
      continue;
    } else if (token === 'a' && sawQuantity && fraction === null && next !== undefined && next in fractionWords) {
      continue;
    } else {
      break;
    }
    sawQuantity = true;
    consumed = position + 1;
  }
  if (!sawQuantity) return null;
  const amount = total + (fraction === null ? 0 : fraction[0] / fraction[1]);
  return { amountScaled: toScaled(amount), consumed };
}

export function normaliseMealTranscript(text) {
  const phrases = [];
  const skipped = [];
  const searchTokens = [];
  for (const source of splitMealPhrases(text)) {
    const tokens = tokeniseWords(source).map((token) => token.value.toLowerCase().replace(/'/g, ''));
    const quantity = parseQuantity(tokens);
    let index = quantity === null ? 0 : quantity.consumed;
    while (index < tokens.length && connectorWords.has(tokens[index])) index += 1;
    const unit = index < tokens.length ? resolveUnitWord(tokens[index]) : null;
    if (unit !== null) {
      index += 1;
      while (index < tokens.length && connectorWords.has(tokens[index])) index += 1;
    }
    const foodWords = tokens.slice(index).filter((word) => !connectorWords.has(word));
    if (foodWords.length === 0) {
      skipped.push(source);
      continue;
    }
    const foodToken = foodWords.map(singulariseWord).join('-');
    phrases.push({
      source,
      foodToken,
      foodLabel: foodWords.map(singulariseWord).join(' '),
      quantity: { amountScaled: quantity === null ? toScaled(1) : quantity.amountScaled, unit },
    });
    if (!searchTokens.includes(foodToken)) searchTokens.push(foodToken);
  }
  return { phrases, searchTokens, skipped };
}
