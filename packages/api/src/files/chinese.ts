import { escapeRegExp } from '@librechat/data-schemas';
import { Converter as toSimplified } from 'opencc-js/t2cn';
import { Converter as toTraditional } from 'opencc-js/cn2t';

const HAN = /\p{Script=Han}/u;

let converters: ReadonlyArray<(text: string) => string> | undefined;

/** Both directions, character by character and with Taiwan phrasing (軟體 ↔ 软件), built on first
 *  use since the dictionaries take a moment to load. */
function getConverters(): ReadonlyArray<(text: string) => string> {
  converters ??= [
    toTraditional({ from: 'cn', to: 'tw' }),
    toTraditional({ from: 'cn', to: 'twp' }),
    toSimplified({ from: 'tw', to: 'cn' }),
    toSimplified({ from: 'twp', to: 'cn' }),
  ];
  return converters;
}

/**
 * Spellings of one word that Taiwanese and Simplified documents use interchangeably and the
 * converter does not link: it writes 账号 as 賬號 and 计划 as 計劃, where Taiwan writes 帳號 and
 * 計畫. A pair is listed as a whole word where one of its characters alone means something else.
 */
const SPELLINGS: ReadonlyArray<readonly string[]> = [
  ['台', '臺', '檯'],
  ['帳', '賬', '账', '帐'],
  ['布', '佈'],
  ['秘', '祕'],
  ['證', '証', '证'],
  ['註', '注'],
  ['鑑', '鑒', '鉴'],
  ['彙', '匯', '汇'],
  ['僱', '雇'],
  ['跡', '蹟', '迹'],
  ['菸', '煙', '烟'],
  ['計畫', '計劃', '计划'],
  ['企劃', '企畫', '企划'],
  ['身分', '身份'],
  ['部分', '部份'],
  ['成分', '成份'],
  ['覆核', '複核', '复核'],
  ['覆查', '複查', '复查'],
  ['回覆', '回復', '回复'],
  ['盡快', '儘快', '尽快'],
  ['周', '週'],
  ['佔', '占'],
  ['託', '托'],
  ['啟', '啓', '启'],
  ['裡', '裏'],
  ['污', '汙'],
  ['群', '羣'],
  ['紀錄', '記錄', '纪录', '记录'],
  ['聯絡', '連絡', '联络', '连络'],
];

const SPELLINGS_OF: ReadonlyMap<string, readonly string[]> = new Map(
  SPELLINGS.flatMap((forms) => forms.map((form) => [form, forms] as const)),
);

/** A listed spelling, whole words ahead of single characters, else one character. */
const TOKEN = new RegExp(
  `${[...SPELLINGS_OF.keys()].sort((a, b) => b.length - a.length).join('|')}|.`,
  'gsu',
);

/** Whitespace a document may hold where a term has none: Chinese wraps between any two characters,
 *  and extracted PDF text ends every visual line with a line break. */
const WRAP = '\\s{0,4}';
/** Longest word matched with `WRAP` and `SPELLINGS`, and longest term with `OPTIONAL_SPACE`; a
 *  longer one is matched as written, since the time a flexible pattern can take on repetitive text
 *  grows with its length. */
const MAX_FLEXIBLE_CHARS = 100;

/** Most whitespace a space in a term stands for, line breaks included. */
const MAX_SPACE_CHARS = 50;
const SPACE = `\\s{1,${MAX_SPACE_CHARS}}`;
/** The same beside a Chinese character, where a document may have no space at all. */
const OPTIONAL_SPACE = `\\s{0,${MAX_SPACE_CHARS}}`;
const STARTS_HAN = /^\p{Script=Han}/u;
const ENDS_HAN = /\p{Script=Han}$/u;

/** `text` as a pattern source, allowing `WRAP` beside every Chinese character. */
function toWrappable(text: string): string {
  let previous = '';
  let source = '';
  for (const char of text) {
    source += previous && (HAN.test(previous) || HAN.test(char)) ? WRAP : '';
    source += escapeRegExp(char);
    previous = char;
  }
  return source;
}

/**
 * A search term with the ways the other Chinese script writes it, the term itself first: a model
 * may search a Traditional document in Simplified characters.
 */
export function chineseVariants(term: string): string[] {
  if (!HAN.test(term)) {
    return [term];
  }
  return [...new Set([term, ...getConverters().map((convert) => convert(term))])];
}

/** The pattern source for one word without whitespace: literal, but matching any listed spelling
 *  of its parts and a line break inside its Chinese text. */
function toWordSource(word: string): string {
  if (word.length > MAX_FLEXIBLE_CHARS) {
    return escapeRegExp(word);
  }
  let previous = '';
  let source = '';
  for (const [token] of word.matchAll(TOKEN)) {
    const wraps = previous && (HAN.test(previous) || HAN.test(token));
    const forms = SPELLINGS_OF.get(token);
    source += wraps ? WRAP : '';
    source += forms ? `(?:${forms.map(toWrappable).join('|')})` : escapeRegExp(token);
    previous = token;
  }
  return source;
}

/** The pattern source for a whole term. A model writes 第 3 條 where the document has 第3條, so a
 *  space beside Chinese text also matches none; between Latin words it stays required. */
export function toTermSource(term: string): string {
  const flexible = term.length <= MAX_FLEXIBLE_CHARS;
  let previous = '';
  let source = '';
  for (const word of term.split(/\s+/)) {
    if (previous) {
      const optional = flexible && (ENDS_HAN.test(previous) || STARTS_HAN.test(word));
      source += optional ? OPTIONAL_SPACE : SPACE;
    }
    source += toWordSource(word);
    previous = word;
  }
  return source;
}

/** The most characters `toTermSource(term)` can match: a source is at least as long as the text it
 *  matches, apart from the whitespace between words. */
export function maxMatchChars(term: string): number {
  return toTermSource(term).length + term.split(/\s+/).length * MAX_SPACE_CHARS;
}
