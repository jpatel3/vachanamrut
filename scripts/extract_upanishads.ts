/**
 * Deterministic extraction of the Sanskrit text of 11 principal Upanishads.
 *
 * Usage: PATH=~/.nvm/versions/node/v20.18.0/bin:$PATH npx tsx scripts/extract_upanishads.ts
 *
 * Reads scripts/raw_sa/upanishads/ (see SOURCES.md there) and writes
 * scripts/extracted/upanishad/{key}.json, one unit per mantra/verse:
 *   { key, name, source, license, units: [{ ref, sanskrit, section }] }
 *
 * All Sanskrit comes from the downloaded files, by code. Nothing is typed or
 * reconstructed by hand, with one exception: the ERRATA table below, whose entries
 * are copied from, and checked at run time against, a second downloaded source
 * (GRETIL IAST or sanskritdocuments ITRANS, converted to Devanagari by the converters
 * in this file). The script fails loudly if a count, a numbering sequence, an erratum
 * or a converter self-test does not match.
 *
 * Sources:
 *   Sanskrit Wikisource (CC BY-SA 4.0): all except Brihadaranyaka.
 *   GRETIL (CC BY-NC-SA 4.0, IAST, converted to Devanagari here): Brihadaranyaka mula only.
 *
 * Output normalisation (see cleanWiki / finishUnit):
 *   - wiki markup, templates, links, URLs, HTML tags, category and "further reading" blocks removed
 *   - ZWJ/ZWNJ and other zero-width characters removed; Vedic accent marks removed
 *   - U+A8F3 (ꣳ, candrabindu-virama) is written as ँ, as in the Isha/Kena/Katha sources
 *   - ASCII "|" and "||" become "।" and "॥"
 *   - the end of every unit is normalised to a single " ॥" (the "॥ N ॥" number is dropped)
 *   - opening/closing shanti-patha, commentator invocations and "iti ... samapta" lines are dropped
 *   - line breaks inside a verse are kept as "\n"
 */

import * as fs from 'fs';
import * as path from 'path';
import { pathToFileURL } from 'url';

const SCRIPTS = import.meta.dirname;
const RAW = path.join(SCRIPTS, 'raw_sa', 'upanishads');
const WIKI = path.join(RAW, 'wikisource');
const GRETIL = path.join(RAW, 'gretil');
const ITX = path.join(RAW, 'sanskritdocuments');
const OUT_DIR = path.join(SCRIPTS, 'extracted', 'upanishad');

export interface Unit {
  ref: string;
  sanskrit: string;
  section: string[];
}
export interface UpanishadOut {
  key: string;
  name: string;
  source: string;
  license: string;
  units: Unit[];
}

function fail(msg: string): never {
  throw new Error(msg);
}
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) fail(msg);
}

// ---------------------------------------------------------------------------------
// Devanagari helpers
// ---------------------------------------------------------------------------------

const DEV_DIGITS = '०१२३४५६७८९';
const devNum = (n: number | string) => String(n).replace(/[0-9]/g, (d) => DEV_DIGITS[+d]);
const asciiNum = (s: string) => s.replace(/[०-९]/g, (d) => String(DEV_DIGITS.indexOf(d)));

// ---------------------------------------------------------------------------------
// IAST -> Devanagari (deterministic converter, used for GRETIL)
// ---------------------------------------------------------------------------------

const IAST_CONS: Record<string, string> = {
  k: 'क', kh: 'ख', g: 'ग', gh: 'घ', 'ṅ': 'ङ',
  c: 'च', ch: 'छ', j: 'ज', jh: 'झ', 'ñ': 'ञ',
  'ṭ': 'ट', 'ṭh': 'ठ', 'ḍ': 'ड', 'ḍh': 'ढ', 'ṇ': 'ण',
  t: 'त', th: 'थ', d: 'द', dh: 'ध', n: 'न',
  p: 'प', ph: 'फ', b: 'ब', bh: 'भ', m: 'म',
  y: 'य', r: 'र', l: 'ल', v: 'व', 'ś': 'श', 'ṣ': 'ष', s: 'स', h: 'ह',
  'ḷ': 'ळ', 'ḷh': 'ळ्ह',
};
// vowel -> [independent, dependent sign ('' for inherent a)]
const IAST_VOW: Record<string, [string, string]> = {
  a: ['अ', ''], 'ā': ['आ', 'ा'], i: ['इ', 'ि'], 'ī': ['ई', 'ी'], u: ['उ', 'ु'], 'ū': ['ऊ', 'ू'],
  'ṛ': ['ऋ', 'ृ'], 'ṝ': ['ॠ', 'ॄ'], 'l\u0325': ['ऌ', 'ॢ'], 'l\u0325\u0304': ['ॡ', 'ॣ'],
  e: ['ए', 'े'], ai: ['ऐ', 'ै'], o: ['ओ', 'ो'], au: ['औ', 'ौ'],
};
const VIRAMA = '्';

/** Convert IAST (NFC or NFD input) to Devanagari. Throws on any unknown character. */
export function iastToDev(input: string): string {
  // input is NFC; vocalic l (l + U+0325 [+ U+0304]) and m-candrabindu (m + U+0310) are kept as
  // combining sequences by NFC, so they are replaced by placeholders explicitly.
  const s = input
    .normalize('NFC')
    .replace(/ṁ/g, 'ṃ')
    .replace(/l\u0325\u0304/g, 'L2')
    .replace(/l\u0325/g, 'L1')
    .replace(/m\u0310|m\u0901/g, '\u0002')
    .replace(/ṃ/g, '\u0001')
    .replace(/ḥ/g, '\u0003');
  const vowKeys = ['L2', 'L1', 'ai', 'au', 'ā', 'ī', 'ū', 'ṛ', 'ṝ', 'a', 'i', 'u', 'e', 'o'];
  const consKeys = Object.keys(IAST_CONS).sort((a, b) => b.length - a.length);
  const vowOf = (k: string) => IAST_VOW[k === 'L2' ? 'l\u0325\u0304' : k === 'L1' ? 'l\u0325' : k];

  let out = '';
  let i = 0;
  // state: 'C' = last emitted a consonant letter lacking a vowel decision; 'V' = after vowel/other
  let pendingCons = false;
  const closeCons = () => {
    if (pendingCons) {
      out += VIRAMA;
      pendingCons = false;
    }
  };
  while (i < s.length) {
    const rest = s.slice(i);
    const ch = s[i];
    // standalone "oṃ" -> ॐ
    if (rest.startsWith('o\u0001') && !pendingCons && (i === 0 || /[\s|,.\-:;'()]/.test(s[i - 1]))) {
      const nxt = rest.slice(2);
      if (nxt === '' || /^[\s|,.\-:;'()]/.test(nxt)) {
        out += 'ॐ';
        i += 2;
        continue;
      }
    }
    // vowel
    const vk = vowKeys.find((k) => rest.startsWith(k));
    if (vk) {
      const [indep, dep] = vowOf(vk);
      if (pendingCons) {
        out += dep;
        pendingCons = false;
      } else {
        out += indep;
      }
      i += vk.length;
      continue;
    }
    // consonant
    const ck = consKeys.find((k) => rest.startsWith(k));
    if (ck) {
      closeCons();
      out += IAST_CONS[ck];
      pendingCons = true;
      i += ck.length;
      continue;
    }
    // everything else ends a consonant cluster
    if (ch === '\u0001') {
      closeCons();
      out += 'ं';
    } else if (ch === '\u0002') {
      closeCons();
      out += 'ँ';
    } else if (ch === '\u0003') {
      closeCons();
      out += 'ः';
    } else if (ch === "'" || ch === '’') {
      closeCons();
      out += 'ऽ';
    } else if (ch === '|') {
      closeCons();
      if (s[i + 1] === '|') {
        out += '॥';
        i++;
      } else out += '।';
    } else if (/[0-9]/.test(ch)) {
      // pluta/prolongation numerals ("nū3") stay as Devanagari digits
      closeCons();
      out += DEV_DIGITS[+ch];
    } else if (/[\s,.\-:;()?!]/.test(ch)) {
      closeCons();
      out += ch;
    } else {
      fail(`iastToDev: unsupported character ${JSON.stringify(ch)} (U+${ch.codePointAt(0)!.toString(16)}) in ${JSON.stringify(s.slice(Math.max(0, i - 20), i + 20))}`);
    }
    i++;
  }
  closeCons();
  return out;
}

function selfTestIast() {
  const cases: [string, string][] = [
    ['pūrṇam adaḥ', 'पूर्णम् अदः'],
    ['pūrṇamadaḥ pūrṇamidaṃ', 'पूर्णमदः पूर्णमिदं'],
    ['pūrṇāt pūrṇam udacyate', 'पूर्णात् पूर्णम् उदच्यते'],
    ['oṃ śāntiḥ', 'ॐ शान्तिः'],
    ['tat tvam asi', 'तत् त्वम् असि'],
    ['yajñasya', 'यज्ञस्य'],
    ['kṣatriyaḥ', 'क्षत्रियः'],
    ['jñānam', 'ज्ञानम्'],
    ['so \'kāmayata', 'सो ऽकामयत'],
    ['pitṝn pitṛ ṛtam', 'पितॄन् पितृ ऋतम्'],
    ['īḷe', 'ईळे'],
    ['kl\u0325ptaḥ', 'कॢप्तः'],
    ['aiśvaryam aupaniṣadam', 'ऐश्वर्यम् औपनिषदम्'],
    ['saṃsāra saṃ', 'संसार सं'],
    ['am\u0310', 'अँ'],
    ['gacchati | gacchati ||', 'गच्छति । गच्छति ॥'],
    ['mantraḥ khalu ghṛtam', 'मन्त्रः खलु घृतम्'],
    ['sarvam ātmā brahma', 'सर्वम् आत्मा ब्रह्म'],
    ['ṭhakāraḥ ḍhakkā', 'ठकारः ढक्का'],
    ['ñ ṅ ṇ', 'ञ् ङ् ण्'],
    ['na iti', 'न इति'],
    ['nū3 iti', 'नू३ इति'],
  ];
  for (const [iast, dev] of cases) {
    const got = iastToDev(iast);
    if (got !== dev) fail(`IAST converter self-test failed: ${JSON.stringify(iast)} -> ${JSON.stringify(got)}, expected ${JSON.stringify(dev)}`);
  }
}

// ---------------------------------------------------------------------------------
// ITRANS -> Devanagari (used only to verify errata against sanskritdocuments files)
// ---------------------------------------------------------------------------------

const IT_VOW: [string, string, string][] = [
  ['R^I', 'ॠ', 'ॄ'], ['R^i', 'ऋ', 'ृ'], ['L^I', 'ॡ', 'ॣ'], ['L^i', 'ऌ', 'ॢ'],
  ['aa', 'आ', 'ा'], ['ii', 'ई', 'ी'], ['uu', 'ऊ', 'ू'], ['ai', 'ऐ', 'ै'], ['au', 'औ', 'ौ'],
  ['a', 'अ', ''], ['A', 'आ', 'ा'], ['i', 'इ', 'ि'], ['I', 'ई', 'ी'], ['u', 'उ', 'ु'], ['U', 'ऊ', 'ू'],
  ['e', 'ए', 'े'], ['o', 'ओ', 'ो'],
];
const IT_CONS: [string, string][] = [
  ['kSh', 'क्ष'], ['j~n', 'ज्ञ'], ['chh', 'छ'], ['Ch', 'छ'], ['kh', 'ख'], ['gh', 'घ'], ['~N', 'ङ'], ['ch', 'च'],
  ['jh', 'झ'], ['~n', 'ञ'], ['Th', 'ठ'], ['Dh', 'ढ'], ['th', 'थ'], ['dh', 'ध'], ['ph', 'फ'], ['bh', 'भ'],
  ['sh', 'श'], ['Sh', 'ष'], ['x', 'क्ष'], ['k', 'क'], ['g', 'ग'], ['c', 'च'], ['j', 'ज'], ['T', 'ट'], ['D', 'ड'],
  ['N', 'ण'], ['t', 'त'], ['d', 'द'], ['n', 'न'], ['p', 'प'], ['b', 'ब'], ['m', 'म'], ['y', 'य'], ['r', 'र'],
  ['l', 'ल'], ['v', 'व'], ['s', 'स'], ['h', 'ह'], ['L', 'ळ'],
];
export function itransToDev(input: string): string {
  const s = input.replace(/\{\\m\+\}/g, '\u0001').replace(/\\-\s*/g, '').replace(/\.N/g, '\u0001').replace(/\.n/g, '\u0001');
  let out = '';
  let pending = false;
  let i = 0;
  const close = () => {
    if (pending) {
      out += VIRAMA;
      pending = false;
    }
  };
  while (i < s.length) {
    const rest = s.slice(i);
    if (rest.startsWith('.h')) {
      close();
      i += 2;
      continue;
    }
    if (rest.startsWith('.a')) {
      close();
      out += 'ऽ';
      i += 2;
      continue;
    }
    // (a)
    const v = IT_VOW.find(([k]) => rest.startsWith(k));
    const c = IT_CONS.find(([k]) => rest.startsWith(k));
    if (c && !(v && v[0].length > c[0].length)) {
      close();
      out += c[1];
      pending = true;
      i += c[0].length;
      continue;
    }
    if (v) {
      if (pending) {
        out += v[2];
        pending = false;
      } else out += v[1];
      i += v[0].length;
      continue;
    }
    const ch = s[i];
    if (ch === 'M') {
      close();
      out += 'ं';
    } else if (ch === 'H') {
      close();
      out += 'ः';
    } else if (ch === '\u0001') {
      close();
      out += 'ँ';
    } else if (ch === '|') {
      close();
      out += '।';
    } else if (/[\s\-]/.test(ch)) {
      close();
      out += ch;
    } else {
      close();
      out += ' ';
    }
    i++;
  }
  close();
  return out;
}

function selfTestItrans() {
  const cases: [string, string][] = [
    ['tapasA chIyate brahma', 'तपसा चीयते ब्रह्म'],
    ['sarvaj~naH sarvavidyasya', 'सर्वज्ञः सर्वविद्यस्य'],
    ['vAchaM sa.nbhavanti', 'वाचं सँभवन्ति'.replace('ँ', 'ं')],
  ];
  for (const [it, dev] of cases) {
    const got = itransToDev(it).replace(/ँ/g, 'ं');
    if (got !== dev) fail(`ITRANS converter self-test failed: ${JSON.stringify(it)} -> ${JSON.stringify(got)}, expected ${JSON.stringify(dev)}`);
  }
}

// ---------------------------------------------------------------------------------
// Text cleaning
// ---------------------------------------------------------------------------------

const ZERO_WIDTH = /[​‌‍⁠﻿]/g;
// Vedic accent marks and extended Devanagari combining signs (U+A8F3 is handled separately)
const ACCENTS = /[॑-॔᳐-᳹꣠-ꣲꣴ-ꣿ]/g;

/** Shared character-level normalisation for all sources. */
function normChars(s: string): string {
  return s
    .normalize('NFC')
    .replace(ZERO_WIDTH, '')
    .replace(ACCENTS, '')
    .replace(/ꣳ/g, 'ँ')
    .replace(/ /g, ' ')
    .replace(/[\t\r]/g, ' ')
    .replace(/\|\|/g, '॥')
    .replace(/।।/g, '॥')
    .replace(/\|/g, '।');
}

/** Strip MediaWiki markup, templates, links, tags, URLs. Keeps headings (== ... ==) as lines. */
export function cleanWiki(raw: string): string {
  let t = raw.replace(/\r/g, '');
  t = t.replace(/<!--[\s\S]*?-->/g, '');
  // templates (possibly nested): remove innermost first
  for (let guard = 0; guard < 10 && /\{\{/.test(t); guard++) t = t.replace(/\{\{[^{}]*\}\}/g, '');
  t = t.replace(/<ref[^>]*\/>/g, '').replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, '');
  // "further reading" footer and everything after it
  t = t.replace(/\n==\s*अधिकाध्ययनाय\s*==[\s\S]*$/, '\n');
  t = t.replace(/\n==\s*संबंधित[\s\S]*$/, '\n');
  // categories and interlanguage-style links
  t = t.replace(/\[\[(?:वर्गः|वर्ग|Category|en)[^\]]*\]\]/g, '');
  // [[a|b]] -> b ; [[a]] -> a
  t = t.replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1').replace(/\[\[([^\]]*)\]\]/g, '$1');
  // parenthesised annotation links such as "([http://... रथन्तरोपरि टिप्पणी])" are editors' notes, not text
  t = t.replace(/\(\s*\[https?:\/\/[^\]]*\]\s*\)/g, '');
  // [http://x label] -> label ; bare URLs removed
  t = t.replace(/\[https?:\/\/[^\s\]]+\s+([^\]]*)\]/g, '$1').replace(/\[https?:\/\/[^\]]*\]/g, '');
  t = t.replace(/https?:\/\/\S+/g, '');
  t = t.replace(/<[^>]+>/g, '');
  t = t.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
  t = t.replace(/'''/g, '').replace(/''/g, '');
  return normChars(t);
}

const hasDev = (s: string) => /[ऀ-ॿ]/.test(s);

/** Lines of a cleaned text, trimmed, with runs of spaces collapsed. Blank lines are kept as ''. */
function toLines(t: string): string[] {
  return t.split('\n').map((l) => l.replace(/ {2,}/g, ' ').trim());
}

// Closing/opening lines that are not mantra text
const CLOSING_LINE = /^॥?\s*इति\s[^।]*(खण्ड|वल्ली|वल्ल्यां|अध्याय|प्रश्न|मुण्डक|उपनिषद|उपनिषत्|समाप्त|अनुवाक)[^।]*$/;

// ---------------------------------------------------------------------------------
// Verse event stream over cleaned wikitext
// ---------------------------------------------------------------------------------

type Ev = { kind: 'head'; text: string } | { kind: 'verse'; num: string; text: string } | { kind: 'stray'; text: string };

const MARKER_SRC = '॥\\s*([०-९0-9]+(?:\\s*\\.\\s*[०-९0-9]+)*)\\s*॥';
const markerRe = () => new RegExp(MARKER_SRC, 'g');

/**
 * Split cleaned wikitext into headings and numbered verses.
 * headRe matches whole lines that are structural headings (they are consumed).
 * dropRe matches whole lines that are dropped (invocations, closing lines).
 */
function events(text: string, headRe: RegExp, dropRe?: RegExp): Ev[] {
  const evs: Ev[] = [];
  let buf: string[] = [];
  const flushStray = () => {
    const s = buf.join('\n').trim();
    if (s) evs.push({ kind: 'stray', text: s });
    buf = [];
  };
  for (const line of toLines(text)) {
    if (!line) continue;
    if (headRe.test(line)) {
      flushStray();
      evs.push({ kind: 'head', text: line });
      continue;
    }
    if (CLOSING_LINE.test(line) && !markerRe().test(line)) continue;
    if (dropRe && dropRe.test(line)) continue;
    let last = 0;
    let m: RegExpExecArray | null;
    const mre = markerRe();
    while ((m = mre.exec(line))) {
      const piece = line.slice(last, m.index).trim();
      if (piece) buf.push(piece);
      evs.push({ kind: 'verse', num: asciiNum(m[1]).replace(/\s+/g, ''), text: buf.join('\n') });
      buf = [];
      last = m.index + m[0].length;
    }
    const tail = line.slice(last).trim();
    if (tail) buf.push(tail);
  }
  flushStray();
  return evs;
}

/** Normalise the body of a verse: join lines, drop trailing punctuation, end with a single ॥. */
export function finishUnit(text: string, joinWrapped = false): string {
  let lines = text
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (joinWrapped) {
    // Prose pages are hard-wrapped at arbitrary points: a line break is kept only after a danda.
    const joined: string[] = [];
    for (const l of lines) {
      if (joined.length && !/[।॥]$/.test(joined[joined.length - 1])) joined[joined.length - 1] += ' ' + l;
      else joined.push(l);
    }
    lines = joined;
  }
  let s = lines.join('\n');
  s = s.replace(/[\s।॥]+$/u, '').replace(/\s+(?=\n)/g, '');
  assert(s.length > 0, 'empty unit');
  return s + ' ॥';
}

// ---------------------------------------------------------------------------------
// Errata
// ---------------------------------------------------------------------------------

interface Erratum {
  id: string;
  /** which cleaned source page the erratum applies to (see readWiki 'tag') */
  page: string;
  find: string;
  replace: string;
  /**
   * Second source used to verify the replacement. The replacement (with verse-number
   * markers removed, spaces/punctuation/nasal variants ignored) must occur in this source
   * after conversion to Devanagari. `gretil:<file stem>` or `itx:<file>`.
   */
  verifiedBy: string;
  /** optional shorter text (a substring of replace) to verify, when the edit ends in a nasal that the second source writes as anusvara */
  probe?: string;
  note: string;
}

const ERRATA: Erratum[] = [
  {
    id: 'katha-1.1.1-marker',
    page: 'katha:1.1',
    find: 'पुत्र आस ॥',
    replace: 'पुत्र आस ॥ १ ॥',
    verifiedBy: 'gretil:sa_kathopaniSad',
    note: 'Wikisource omits the verse number of 1.1.1. GRETIL kau_1.1 ends with the same words; sanskritdocuments katha.itx numbers it 1.',
  },
  {
    id: 'katha-1.1.3-marker',
    page: 'katha:1.1',
    find: 'ता ददत् ॥ ३',
    replace: 'ता ददत् ॥ ३ ॥',
    verifiedBy: 'gretil:sa_kathopaniSad',
    note: 'Wikisource truncates the closing danda of verse 3. GRETIL kau_1.3 ends with the same words; katha.itx numbers it 3.',
  },
  {
    id: 'prashna-3.4-marker',
    page: 'prashna:3',
    find: 'पृथगेव सन्निधत्ते',
    replace: 'पृथगेव सन्निधत्ते ॥ ४ ॥',
    verifiedBy: 'gretil:sa_praznopaniSad-comm',
    note: 'Wikisource omits the verse number of 3.4. GRETIL prup_3.4 ends with the same words ("pṛthag eva saṃnidhatte").',
  },
  {
    id: 'chandogya-2.9.6-garbha',
    page: 'chandogya:2',
    find: 'तदस्य दर्भा अन्वायत्ता',
    replace: 'तदस्य गर्भा अन्वायत्ता',
    verifiedBy: 'gretil:sa_chAndogyopaniSad-comm',
    note: 'Wikisource reads darbhā (grass); GRETIL 2.9.6 reads "tad asya garbhā anvāyattāḥ" (embryos), which fits pratihṛtā nāvapadyante.',
  },
  {
    id: 'mundaka-1.1.9-tapah',
    page: 'mundaka',
    find: 'ज्ञानमयं तापः',
    replace: 'ज्ञानमयं तपः',
    verifiedBy: 'itx:mundaka',
    note: 'SOURCES.md known defect. mundaka.itx 1.1.9: "yaH sarvaj~naH sarvavidyasya j~nAnamayaM tapaH".',
  },
  {
    id: 'mundaka-1.1.9-jayate',
    page: 'mundaka',
    find: 'रूपमन्नं च जायाते',
    replace: 'रूपमन्नं च जायते',
    verifiedBy: 'itx:mundaka',
    note: 'SOURCES.md known defect. mundaka.itx 1.1.9: "tasmAdetadbrahma nAma rUpamannaM ca jAyate".',
  },
  {
    id: 'chandogya-2.3.1-marker',
    page: 'chandogya:2',
    find: 'स प्रतिहार ॥ ४ ॥',
    replace: 'स प्रतिहार ॥ १ ॥',
    verifiedBy: 'gretil:sa_chAndogyopaniSad-comm',
    note: 'SOURCES.md known defect: the first verse of 2.3 is numbered 4 on Wikisource. GRETIL chup_2,3.1 ends with the same words ("sa pratihāraḥ"); 2.3 has verses 1 and 2.',
  },
  {
    id: 'chandogya-6.6.5-marker',
    page: 'chandogya:6',
    find: 'तथा सोम्येति होवाच ॥ ६ ॥',
    replace: 'तथा सोम्येति होवाच ॥ ५ ॥',
    verifiedBy: 'gretil:sa_chAndogyopaniSad-comm',
    note: 'SOURCES.md known defect: the last verse of 6.6 is numbered 6 on Wikisource. GRETIL has chup_6,6.1-5 (five verses) and chup_6,6.5 ends with the same words ("tathā saumyeti hovāca").',
  },
  { id: "katha-2.3.15-yada", page: "katha:2.3", find: "यथा सर्वे प्रभिद्यन्ते", replace: "यदा सर्वे प्रभिद्यन्ते", verifiedBy: "gretil:sa_kathopaniSad", note: "Wikisource typo \"yathā\" for \"yadā\"." },
  { id: "kena-1.2-sandhi", page: "kena", find: "चक्षुषश्चक्षुः ।\nअतिमुच्य", replace: "चक्षुषश्चक्षुरतिमुच्य", verifiedBy: "itx:kena", note: "Wikisource splits the sandhi and inserts a danda." },
  { id: "kena-2.1-mimamsyam", page: "kena", find: "मीमाँस्येमेव", replace: "मीमांस्यमेव", verifiedBy: "itx:kena", note: "Wikisource typo." },
  { id: "kena-3.10-datum", page: "kena", find: "शशाकादतुम्", replace: "शशाकादातुम्", probe: "शशाकादातु", verifiedBy: "itx:kena", note: "Wikisource typo (short a)." },
  { id: "kena-4.8-tasyai", page: "kena", find: "तसै तपो", replace: "तस्यै तपो", verifiedBy: "itx:kena", note: "Wikisource typo (missing conjunct)." },
  { id: "mundaka-1.2.13-tattvato", page: "mundaka", find: "तां तत्वतो", replace: "तां तत्त्वतो", verifiedBy: "itx:mundaka", note: "Wikisource spelling typo." },
  { id: "mundaka-2.1.3-prano", page: "mundaka", find: "जायते प्रणो मनः", replace: "जायते प्राणो मनः", verifiedBy: "itx:mundaka", note: "Wikisource typo." },
  { id: "mundaka-2.1.4-agnir", page: "mundaka", find: "अग्नीर्मूर्धा", replace: "अग्निर्मूर्धा", verifiedBy: "itx:mundaka", note: "Wikisource typo." },
  { id: "mundaka-2.1.4-prano", page: "mundaka", find: "वायुः प्रणो हृदयं", replace: "वायुः प्राणो हृदयं", verifiedBy: "itx:mundaka", note: "Wikisource typo." },
  { id: "mundaka-2.1.7-shraddha", page: "mundaka", find: "श्रद्ध सत्यं", replace: "श्रद्धा सत्यं", verifiedBy: "itx:mundaka", note: "Wikisource typo." },
  { id: "mundaka-2.2.4-sharo", page: "mundaka", find: "धनुः शारो ह्यात्मा", replace: "धनुः शरो ह्यात्मा", verifiedBy: "itx:mundaka", note: "Wikisource typo." },
  { id: "mundaka-2.2.9-jyotisham", page: "mundaka", find: "ज्योतिषं ज्योतिस्तद्", replace: "ज्योतिषां ज्योतिस्तद्", verifiedBy: "itx:mundaka", note: "Wikisource typo." },
  { id: "mundaka-3.1.4-prano", page: "mundaka", find: "प्रणो ह्येष यः", replace: "प्राणो ह्येष यः", verifiedBy: "itx:mundaka", note: "Wikisource typo." },
  { id: "mundaka-3.1.7-pashyatsu", page: "mundaka", find: "पश्यन्त्विहैव", replace: "पश्यत्स्विहैव", verifiedBy: "itx:mundaka", note: "Wikisource typo." },
  { id: "mundaka-3.1.8-karmana", page: "mundaka", find: "तपसा कर्मण वा", replace: "तपसा कर्मणा वा", verifiedBy: "itx:mundaka", note: "Wikisource typo." },
  { id: "aitareya-1.1.1-kincana", page: "aitareya", find: "न्नान्यत्किञ्चचन", replace: "न्नान्यत्किञ्चन", verifiedBy: "itx:aitareya", note: "Wikisource has a doubled \"ca\"." },
  { id: "aitareya-3.1.2-drishtir", page: "aitareya", find: "दृष्टिधृर्तिमतिर्मनीषा", replace: "दृष्टिर्धृतिर्मतिर्मनीषा", verifiedBy: "gretil:sa_aitareyopaniSad-comm", note: "Wikisource has scrambled letters (dṛṣṭidhṛrtimati); GRETIL reads dṛṣṭir dhṛtir matir manīṣā (aitareya.itx drops the r of dhṛtir)." },
  { id: "prashna-1.7-vishvarupah", page: "prashna:1", find: "विश्वरुपः", replace: "विश्वरूपः", verifiedBy: "itx:prashna", note: "Wikisource short u." },
  { id: "prashna-2.1-praja", page: "prashna:2", find: "प्रचां दिधारयन्ते कतर एतत् प्रकशयन्ते", replace: "प्रजां विधारयन्ते कतर एतत् प्रकाशयन्ते", verifiedBy: "itx:prashna", note: "Wikisource typos." },
  { id: "prashna-3.1-kaushalyah", page: "prashna:3", find: "कौशल्यष्चाश्वलायनः", replace: "कौशल्यश्चाश्वलायनः", verifiedBy: "itx:prashna", note: "Wikisource typo." },
  { id: "prashna-3.2-atiprashnan", page: "prashna:3", find: "ातिप्रष्नान्", replace: "ातिप्रश्नान्", verifiedBy: "itx:prashna", note: "Wikisource typo." },
  { id: "prashna-4.5-pashyati", page: "prashna:4", find: "पस्यति", replace: "पश्यति", verifiedBy: "itx:prashna", note: "Wikisource typo." },
  { id: "prashna-4.8-ghranam", page: "prashna:4", find: "ग्राणं च", replace: "घ्राणं च", verifiedBy: "itx:prashna", note: "Wikisource typo." },
  { id: "prashna-6.1-yadyaham", page: "prashna:6", find: "यध्यहमिमम", replace: "यद्यहमिमम", verifiedBy: "itx:prashna", note: "Wikisource typo." },
  { id: "prashna-1.15-pratishthitam", page: "prashna:1", find: "प्रतिष्टितम्", replace: "प्रतिष्ठितम्", verifiedBy: "itx:prashna", note: "Wikisource ṭ for ṭh." },
  { id: "prashna-2.4-tasmimshcha-1", page: "prashna:2", find: "तस्मि/श्च प्रतिष्ठमाने", replace: "तस्मिंश्च प्रतिष्ठमाने", verifiedBy: "itx:prashna", note: "Wikisource has a slash for the anusvara." },
  { id: "prashna-2.4-tasmimshcha-2", page: "prashna:2", find: "तस्मि/ष्च प्रत्ष्ठमाने", replace: "तस्मिंश्च प्रतिष्ठमाने", verifiedBy: "itx:prashna", note: "Wikisource typos." },
  { id: "prashna-2.12-kuru", page: "prashna:2", find: "तां कुरू मोत्क्रमीः", replace: "तां कुरु मोत्क्रमीः", verifiedBy: "itx:prashna", note: "Wikisource long u." },
  { id: "prashna-3.4-adhitishtha", page: "prashna:3", find: "ग्रामानधितिष्टस्वेत्येवमेवैष", replace: "ग्रामानधितिष्ठस्वेत्येवमेवैष", verifiedBy: "itx:prashna", note: "Wikisource ṭ for ṭh." },
  { id: "prashna-3.5-pratishthate", page: "prashna:3", find: "प्रातिष्टते मध्ये", replace: "प्रतिष्ठते मध्ये", verifiedBy: "gretil:sa_praznopaniSad-comm", note: "Wikisource typo." },
  { id: "prashna-3.9-sampadyamanaih", page: "prashna:3", find: "सम्पध्यमानैः", replace: "सम्पद्यमानैः", verifiedBy: "itx:prashna", note: "Wikisource typo." },
  { id: "prashna-4.1-sampratishthita", page: "prashna:4", find: "सम्प्रतिष्टिता", replace: "सम्प्रतिष्ठिता", verifiedBy: "itx:prashna", note: "Wikisource ṭ for ṭh." },
  { id: "shvetashvatara-1.11-kleshaih", page: "shvet:1", find: "क्लेशेर्जन्म", replace: "क्लेशैर्जन्म", verifiedBy: "itx:shveta", note: "Wikisource typo." },
  { id: "shvetashvatara-1.14-pashyen", page: "shvet:1", find: "पश्यन्निगूढवत्", replace: "पश्येन्निगूढवत्", verifiedBy: "itx:shveta", note: "Wikisource typo." },
  { id: "shvetashvatara-1.16-brahmo", page: "shvet:1", find: "ब्रह्मॊपनिषत्परमिति", replace: "ब्रह्मोपनिषत्परमिति", probe: "ब्रह्मोपनिषत्परं", verifiedBy: "gretil:sa_zvetAzvataropaniSad", note: "Wikisource uses the Dravidian short o (U+094A)." },
  { id: "shvetashvatara-2.17-devo", page: "shvet:2", find: "यो देवॊऽग्नौ", replace: "यो देवोऽग्नौ", verifiedBy: "itx:shveta", note: "Wikisource uses the Dravidian short o (U+094A)." },
  { id: "shvetashvatara-5.1-avidya", page: "shvet:5", find: "क्षरं त्वविद्यां ह्यमृतं", replace: "क्षरं त्वविद्या ह्यमृतं", verifiedBy: "gretil:sa_zvetAzvataropaniSad", note: "Wikisource stray anusvara." },
  { id: "shvetashvatara-6.15-hamso", page: "shvet:6", find: "एको हंसः भुवनस्यास्य", replace: "एको हंसो भुवनस्यास्य", verifiedBy: "gretil:sa_zvetAzvataropaniSad", note: "Wikisource unsandhied visarga." },
  { id: "prashna-4.2-ehsha", page: "prashna:4", find: "तर्ह्यॆष", replace: "तर्ह्येष", verifiedBy: "itx:prashna", note: "Wikisource uses short e (U+0946)." },
];
let erratumCount = 0;

/** Comparison key: letters only, nasal variants merged. Used to verify errata. */
const DEP_VOWEL: Record<string, string> = { अ: '', आ: 'ा', इ: 'ि', ई: 'ी', उ: 'ु', ऊ: 'ू', ऋ: 'ृ', ए: 'े', ऐ: 'ै', ओ: 'ो', औ: 'ौ' };
export function skeleton(dev: string): string {
  return dev
    .normalize('NFC')
    // word-final consonant + virama before a vowel-initial word: undo the sandhi spacing
    .replace(/([\u0915-\u0939])\u094D[ \t]+([अआइईउऊऋएऐओऔ])/g, (_m, c: string, v: string) => c + DEP_VOWEL[v])
    .replace(ZERO_WIDTH, '')
    // pragrhya-style "o a-" vs avagraha spelling
    .replace(/([ोे])[ \t]+अ/g, '$1')
    .replace(/[ꣳँ]/g, 'ं')
    .replace(/[ङञणनम]्(?=[कखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसह])/g, 'ं')
    .replace(/[^\u0900-\u097F]/g, '')
    .replace(/[\u0964-\u096F\u093D]/g, '');
}

const secondSourceCache = new Map<string, string>();
function secondSource(spec: string): string {
  let v = secondSourceCache.get(spec);
  if (v !== undefined) return v;
  const [kind, name] = spec.split(':');
  if (kind === 'gretil') {
    const txt = fs.readFileSync(path.join(GRETIL, `${name}.txt`), 'utf-8');
    // text after the "# Text" header only
    const body = txt.slice(txt.indexOf('\n# Text'));
    v = skeleton(
      body
        .split('\n')
        .map((l) => {
          try {
            return iastToDev(l.replace(/(\|\||\/\/)\s*[A-Za-z]+_[\d.,:\-]+\s*(\|\||\/\/)?/g, '').replace(/\//g, '|'));
          } catch {
            return '';
          }
        })
        .join('\n'),
    );
  } else if (kind === 'itx') {
    const txt = fs.readFileSync(path.join(ITX, `${name}.itx`), 'utf-8');
    v = skeleton(
      txt
        .split('\n')
        .filter((l) => !l.startsWith('%') && !l.startsWith('\\') && !l.startsWith('#'))
        .map((l) => itransToDev(l))
        .join('\n'),
    );
  } else fail(`unknown second source ${spec}`);
  secondSourceCache.set(spec, v);
  return v;
}

function applyErrata(page: string, text: string): string {
  let t = text;
  for (const e of ERRATA.filter((x) => x.page === page)) {
    const n = t.split(e.find).length - 1;
    assert(n === 1, `erratum ${e.id}: expected exactly one match for find text on page ${page}, found ${n}`);
    const probe = skeleton((e.probe ?? e.replace).replace(markerRe(), ''));
    assert(probe.length >= 6, `erratum ${e.id}: replacement too short to verify`);
    assert(
      secondSource(e.verifiedBy).includes(probe),
      `erratum ${e.id}: replacement not found in second source ${e.verifiedBy}`,
    );
    t = t.replace(e.find, () => e.replace);
    erratumCount++;
  }
  return t;
}

// ---------------------------------------------------------------------------------
// Source reading
// ---------------------------------------------------------------------------------

const wikiUrls: Record<string, Set<string>> = {};
function wikiFile(key: string, file: string): string {
  const p = path.join(WIKI, key, file);
  assert(fs.existsSync(p), `missing source file ${p}`);
  (wikiUrls[key] ??= new Set()).add(
    'https://sa.wikisource.org/wiki/' + file.replace(/\.wikitext$/, '').replace(/__/g, '/').replace(/ /g, '_'),
  );
  return p;
}
function readWiki(key: string, file: string, tag: string): string {
  const raw = fs.readFileSync(wikiFile(key, file), 'utf-8');
  return applyErrata(tag, cleanWiki(raw));
}
const sourceOf = (key: string) => [...wikiUrls[key]].join(' ');

/** Text after the first line matching re (exclusive). */
function after(text: string, re: RegExp, what: string): string {
  const lines = text.split('\n');
  const idx = lines.findIndex((l) => re.test(l.trim()));
  assert(idx >= 0, `anchor not found: ${what}`);
  return lines.slice(idx + 1).join('\n');
}

/** If a shanti-patha line occurs before the first numbered verse, return the text after it. */
function afterOpeningShanti(text: string): string {
  const lines = text.split('\n');
  const firstMarker = lines.findIndex((l) => markerRe().test(l));
  const idx = lines.findIndex((l) => SHANTI_LINE.test(l.trim()));
  if (idx >= 0 && (firstMarker < 0 || idx < firstMarker)) return lines.slice(idx + 1).join('\n');
  return text;
}

const SHANTI_LINE = /^॥?\s*ॐ?\s*शा(न्|ं)तिः\s*शा(न्|ं)तिः\s*शा(न्|ं)तिः\s*॥?\.?$/;
const NEVER = /(?!)/;

function expectSeq(what: string, nums: string[], expected: number) {
  assert(nums.length === expected, `${what}: expected ${expected} verses, got ${nums.length}`);
  nums.forEach((n, i) => assert(n === String(i + 1), `${what}: verse marker ${n} at position ${i + 1}`));
}

function section(...parts: [string, number | string][]): string[] {
  return parts.map(([w, n]) => `${w} ${devNum(n)}`);
}

// ---------------------------------------------------------------------------------
// Per-Upanishad extractors
// ---------------------------------------------------------------------------------

function simpleVerses(evs: Ev[]): { num: string; text: string }[] {
  return evs.filter((e): e is Extract<Ev, { kind: 'verse' }> => e.kind === 'verse').map((e) => ({ num: e.num, text: e.text }));
}

function isha(): UpanishadOut {
  const key = 'isha';
  let t = readWiki(key, 'ईशोपनिषत्.wikitext', 'isha');
  t = after(t, /^॥\s*अथ ईशोपनिषत्\s*॥$/, 'isha start');
  const vs = simpleVerses(events(t, NEVER, SHANTI_LINE));
  expectSeq('isha', vs.map((v) => v.num), 18);
  return {
    key, name: 'Isha Upanishad', source: sourceOf(key), license: 'CC BY-SA 4.0',
    units: vs.map((v, i) => ({ ref: String(i + 1), sanskrit: finishUnit(v.text), section: [] })),
  };
}

function kena(): UpanishadOut {
  const key = 'kena';
  const t = readWiki(key, 'केनोपनिषद्.wikitext', 'kena');
  const evs = events(t, /^==[^=].*==$/);
  const units: Unit[] = [];
  let khanda = 0;
  let nums: string[] = [];
  const per: number[] = [];
  for (const e of evs) {
    if (e.kind === 'head') {
      khanda++;
      nums = [];
      per.push(0);
    } else if (e.kind === 'verse' && khanda > 0) {
      nums.push(e.num);
      assert(e.num === String(nums.length), `kena ${khanda}: marker ${e.num} at position ${nums.length}`);
      per[khanda - 1]++;
      units.push({ ref: `${khanda}.${e.num}`, sanskrit: finishUnit(e.text), section: section(['खण्ड', khanda]) });
    }
  }
  assert(khanda === 4, `kena: expected 4 khandas, got ${khanda}`);
  assert(per.join(',') === '9,5,12,9', `kena: per-khanda counts ${per.join(',')}`);
  assert(units.length === 35, `kena: expected 35, got ${units.length}`);
  return { key, name: 'Kena Upanishad', source: sourceOf(key), license: 'CC BY-SA 4.0', units };
}

const ADHYAYA_ORD = ['प्रथमो', 'द्वितीयो', 'तृतीयो', 'चतुर्थो', 'पञ्चमो', 'षष्ठो'];
void ADHYAYA_ORD;

function katha(): UpanishadOut {
  const key = 'katha';
  const pages: [number, number, string, number][] = [
    [1, 1, 'कठोपनिषत्__प्रथमोध्यायः__प्रथमवल्ली.wikitext', 29],
    [1, 2, 'कठोपनिषत्__प्रथमोध्यायः__द्वितीयवल्ली.wikitext', 25],
    [1, 3, 'कठोपनिषत्__प्रथमोध्यायः__तृतीयवल्ली.wikitext', 17],
    [2, 1, 'कठोपनिषत्__द्वितीयोध्यायः__प्रथमवल्ली.wikitext', 15],
    [2, 2, 'कठोपनिषत्__द्वितीयोध्यायः__द्वितीयवल्ली.wikitext', 15],
    [2, 3, 'कठोपनिषत्__द्वितीयोध्यायः__तृतीयवल्ली.wikitext', 18],
  ];
  const units: Unit[] = [];
  for (const [a, v, file, expected] of pages) {
    let t = readWiki(key, file, `katha:${a}.${v}`);
    t = afterOpeningShanti(t);
    let vs = simpleVerses(events(t, NEVER, SHANTI_LINE));
    if (a === 2 && v === 3) {
      // Wikisource numbers the closing shanti mantra "19"; it is not a mantra of the Upanishad
      assert(vs.length === 19 && vs[18].num === '19' && /^सह\s*नाववतु/.test(vs[18].text), 'katha 2.3: expected a numbered closing shanti as verse 19');
      vs = vs.slice(0, 18);
    }
    expectSeq(`katha ${a}.${v}`, vs.map((x) => x.num), expected);
    for (const x of vs) {
      units.push({ ref: `${a}.${v}.${x.num}`, sanskrit: finishUnit(x.text), section: section(['अध्याय', a], ['वल्ली', v]) });
    }
  }
  assert(units.length === 119, `katha: expected 119, got ${units.length}`);
  return { key, name: 'Katha Upanishad', source: sourceOf(key), license: 'CC BY-SA 4.0', units };
}

function prashna(): UpanishadOut {
  const key = 'prashna';
  const ords = ['प्रथमः', 'द्वितीयः', 'तृतीयः', 'चतुर्थः', 'पञ्चमः', 'षष्ठः'];
  const expected = [16, 13, 12, 11, 7, 8];
  const units: Unit[] = [];
  ords.forEach((o, i) => {
    const q = i + 1;
    let t = readWiki(key, `प्रश्नोपनिषत्__${o} प्रश्नः.wikitext`, `prashna:${q}`);
    t = afterOpeningShanti(t);
    const vs = simpleVerses(events(t, /^॥\s*\S+\s*प्रश्नः\s*॥$/, SHANTI_LINE));
    expectSeq(`prashna ${q}`, vs.map((x) => x.num), expected[i]);
    for (const x of vs) units.push({ ref: `${q}.${x.num}`, sanskrit: finishUnit(x.text, true), section: section(['प्रश्न', q]) });
  });
  assert(units.length === 67, `prashna: expected 67, got ${units.length}`);
  return { key, name: 'Prashna Upanishad', source: sourceOf(key), license: 'CC BY-SA 4.0', units };
}

function mundaka(): UpanishadOut {
  const key = 'mundaka';
  const t = readWiki(key, 'मुण्डकोपनिषद्.wikitext', 'mundaka');
  const evs = events(t, /^॥\s*(प्रथम|द्वितीय|तृतीय)\s*मुण्डके\s*\S+\s*खण्डः\s*॥$/, SHANTI_LINE);
  const units: Unit[] = [];
  const expected: Record<string, number> = { '1.1': 9, '1.2': 13, '2.1': 10, '2.2': 11, '3.1': 10, '3.2': 11 };
  const seen: Record<string, number> = {};
  let khanda = 0; // running count of heads: 1..6
  const order = ['1.1', '1.2', '2.1', '2.2', '3.1', '3.2'];
  for (const e of evs) {
    if (e.kind === 'head') khanda++;
    else if (e.kind === 'verse') {
      assert(khanda >= 1, 'mundaka: verse before first heading');
      const ctx = order[khanda - 1];
      const parts = e.num.split('.');
      assert(parts.length === 3 && `${parts[0]}.${parts[1]}` === ctx, `mundaka: marker ${e.num} inside ${ctx}`);
      seen[ctx] = (seen[ctx] ?? 0) + 1;
      assert(+parts[2] === seen[ctx], `mundaka ${ctx}: marker ${e.num} at position ${seen[ctx]}`);
      units.push({ ref: e.num, sanskrit: finishUnit(e.text), section: section(['मुण्डक', parts[0]], ['खण्ड', parts[1]]) });
    }
  }
  assert(khanda === 6, `mundaka: expected 6 khandas, got ${khanda}`);
  for (const k of order) assert(seen[k] === expected[k], `mundaka ${k}: expected ${expected[k]}, got ${seen[k]}`);
  assert(units.length === 64, `mundaka: expected 64, got ${units.length}`);
  return { key, name: 'Mundaka Upanishad', source: sourceOf(key), license: 'CC BY-SA 4.0', units };
}

function mandukya(): UpanishadOut {
  const key = 'mandukya';
  let t = readWiki(key, 'माण्डुक्योपनिषत्.wikitext', 'mandukya');
  t = after(t, /^॥\s*अथ माण्डूक्योपनिषत्\s*॥$/, 'mandukya start');
  const vs = simpleVerses(events(t, NEVER, /^हरिः\s*(ॐ|ओम्)\s*।?$/));
  expectSeq('mandukya', vs.map((v) => v.num), 12);
  return {
    key, name: 'Mandukya Upanishad', source: sourceOf(key), license: 'CC BY-SA 4.0',
    units: vs.map((v, i) => ({ ref: String(i + 1), sanskrit: finishUnit(v.text, true), section: [] })),
  };
}


function aitareya(): UpanishadOut {
  const key = 'aitareya';
  let t = readWiki(key, 'ऐतरेयोपनिषद्.wikitext', 'aitareya');
  const evs = events(t, /^॥\s*अथ\s*ऐतर\S*\s.*(खण्डः|ध्यायः)\s*॥$/, SHANTI_LINE);
  // headings in order: 1.1, 1.2, 1.3 (khanda headings), then chapter 2, chapter 3 (chapter headings)
  const heads = evs.filter((e) => e.kind === 'head').map((e) => (e as { text: string }).text);
  assert(heads.length === 5, `aitareya: expected 5 headings, got ${heads.length}`);
  heads.forEach((h, i) => assert((i < 3) === /खण्डः/.test(h), `aitareya: unexpected heading kind: ${h}`));
  const ctx: [number, number][] = [[1, 1], [1, 2], [1, 3], [2, 1], [3, 1]];
  const expected = [4, 5, 14, 6, 4];
  const units: Unit[] = [];
  let h = -1;
  let n = 0;
  for (const e of evs) {
    if (e.kind === 'head') {
      h++;
      n = 0;
    } else if (e.kind === 'verse' && h >= 0) {
      n++;
      assert(e.num === String(n), `aitareya heading ${h}: marker ${e.num} at position ${n}`);
      const [a, k] = ctx[h];
      assert(n <= expected[h], `aitareya ${a}.${k}: more than ${expected[h]} verses`);
      units.push({
        ref: `${a}.${k}.${n}`,
        sanskrit: finishUnit(e.text),
        // chapters 2 and 3 have no khanda division in the source; they are treated as khanda 1
        section: a === 1 ? section(['अध्याय', a], ['खण्ड', k]) : section(['अध्याय', a]),
      });
    }
  }
  const per = ctx.map(([a, k]) => units.filter((u) => u.ref.startsWith(`${a}.${k}.`)).length);
  assert(per.join(',') === expected.join(','), `aitareya: per-section counts ${per.join(',')}`);
  assert(units.length === 33, `aitareya: expected 33, got ${units.length}`);
  return { key, name: 'Aitareya Upanishad', source: sourceOf(key), license: 'CC BY-SA 4.0', units };
}

function shvetashvatara(): UpanishadOut {
  const key = 'shvetashvatara';
  const ords = ['प्रथमः', 'द्वितीयः', 'तृतीयः', 'चतुर्थः', 'पञ्चमः', 'षष्ठः'];
  const expected = [16, 17, 21, 22, 14, 23];
  const units: Unit[] = [];
  ords.forEach((o, i) => {
    const a = i + 1;
    const t = readWiki(key, `श्वेताश्वतरोपनिषत्__${o} अध्यायः.wikitext`, `shvet:${a}`);
    const evs = events(t, /^॥\s*\S*ध्यायः\s*॥$/, SHANTI_LINE);
    assert(evs.filter((e) => e.kind === 'head').length === 1, `shvetashvatara ${a}: expected one chapter heading`);
    const vs = simpleVerses(evs);
    expectSeq(`shvetashvatara ${a}`, vs.map((x) => x.num), expected[i]);
    for (const x of vs) units.push({ ref: `${a}.${x.num}`, sanskrit: finishUnit(x.text), section: section(['अध्याय', a]) });
  });
  assert(units.length === 113, `shvetashvatara: expected 113, got ${units.length}`);
  return { key, name: 'Shvetashvatara Upanishad', source: sourceOf(key), license: 'CC BY-SA 4.0', units };
}

function chandogya(): { out: UpanishadOut; khandas: number } {
  const key = 'chandogya';
  const expectedKhandas = [13, 24, 19, 17, 24, 16, 26, 15];
  const units: Unit[] = [];
  let khandas = 0;
  const khandaHead = /^[0-9.]*\s*॥\s*[0-9.]*\s*[^\s॥]+\s+खण्डः\s*॥\s*[०-९.]*$/;
  for (let a = 1; a <= 8; a++) {
    const t = readWiki(key, `छान्दोग्योपनिषद्__अध्यायः ${devNum(a)}.wikitext`, `chandogya:${a}`);
    const evs = events(t, khandaHead, SHANTI_LINE);
    let k = 0;
    let n = 0;
    for (const e of evs) {
      if (e.kind === 'head') {
        k++;
        n = 0;
      } else if (e.kind === 'verse' && k > 0) {
        n++;
        assert(e.num === String(n), `chandogya ${a}.${k}: marker ${e.num} at position ${n}`);
        units.push({ ref: `${a}.${k}.${n}`, sanskrit: finishUnit(e.text), section: section(['प्रपाठक', a], ['खण्ड', k]) });
      }
    }
    assert(k === expectedKhandas[a - 1], `chandogya ${a}: expected ${expectedKhandas[a - 1]} khandas, got ${k}`);
    khandas += k;
  }
  assert(khandas === 154, `chandogya: expected 154 khandas, got ${khandas}`);
  return { out: { key, name: 'Chandogya Upanishad', source: sourceOf(key), license: 'CC BY-SA 4.0', units }, khandas };
}


function taittiriya(): UpanishadOut {
  const key = 'taittiriya';
  const vallis: [string, string, number][] = [
    ['शिक्षावल्ली', 'तैत्तिरीयोपनिषदत्__शिक्षावल्ली.wikitext', 12],
    ['ब्रह्मानन्दवल्ली', 'तैत्तिरीयोपनिषदत्__ब्रह्मानन्दवल्ली.wikitext', 9],
    ['भृगुवल्ली', 'तैत्तिरीयोपनिषदत्__भृगुवल्ली.wikitext', 10],
  ];
  const units: Unit[] = [];
  vallis.forEach(([vname, file, expected], vi) => {
    const t = readWiki(key, file, `taittiriya:${vi + 1}`);
    // paragraphs per anuvaka. Anuvaka headings are "== ... ==" lines (several are misspelt in the source,
    // so they are counted in order, not parsed). An empty "== ==" heading ends the text.
    const anuvakas: string[][][] = [];
    let cur: string[][] | null = null;
    let para: string[] = [];
    const flush = () => {
      if (para.length && cur) cur.push(para);
      para = [];
    };
    let ended = false;
    for (const line of toLines(t)) {
      if (ended) break;
      const h = /^==+\s*(.*?)\s*==+$/.exec(line);
      if (h) {
        flush();
        if (!h[1]) {
          ended = true;
          continue;
        }
        assert(/वा?क/.test(h[1]) || /अनुवा/.test(h[1]), `taittiriya ${vname}: unexpected heading ${h[1]}`);
        cur = [];
        anuvakas.push(cur);
        continue;
      }
      if (!line) {
        flush();
        continue;
      }
      para.push(line);
    }
    flush();
    assert(anuvakas.length === expected, `taittiriya ${vname}: expected ${expected} anuvakas, got ${anuvakas.length}`);
    anuvakas.forEach((paras, ai) => {
      // The Wikisource pages interleave Shankara's bhashya (and a commentator's invocation) with the mula.
      // Mula paragraphs use spaced dandas (" ।"); commentary and invocation verses use unspaced ones ("।").
      const mula: string[] = [];
      for (const p of paras) {
        const joined = p.join(' ');
        const spaced = (joined.match(/ ।/g) ?? []).length;
        const tight = (joined.match(/[^\s]।/g) ?? []).length;
        if (!(spaced > 0 && spaced > tight)) continue;
        if (/^ॐ?\s*सह\s*नाववतु/.test(joined)) continue; // closing shanti-patha
        let q = joined.replace(markerRe(), ' ॥ ');
        // trailing shanti-patha invocation inside the paragraph
        q = q.replace(/\s*ॐ\s*शा(न्|ं)तिः\s*शा(न्|ं)तिः\s*शा(न्|ं)तिः\s*॥?\s*$/, '');
        q = q.replace(/\s+/g, ' ').trim();
        if (q) mula.push(q);
      }
      assert(mula.length > 0, `taittiriya ${vname} anuvaka ${ai + 1}: no mula paragraph found`);
      units.push({
        ref: `${vi + 1}.${ai + 1}`,
        sanskrit: finishUnit(mula.join('\n')),
        section: [vname, `अनुवाक ${devNum(ai + 1)}`],
      });
    });
  });
  assert(units.length === 31, `taittiriya: expected 31 anuvakas, got ${units.length}`);
  return { key, name: 'Taittiriya Upanishad', source: sourceOf(key), license: 'CC BY-SA 4.0', units };
}

// ---------------------------------------------------------------------------------
// Brihadaranyaka (GRETIL, IAST -> Devanagari)
// ---------------------------------------------------------------------------------

const BU_FILE = 'sa_bRhadAraNyakopaniSadkANva-recension-comm.txt';
const BU_EXPECTED: number[] = [6, 6, 9, 6, 15, 5]; // brahmanas per adhyaya
const BU_MARKER = /\|{1,2}\s*brhup_([0-9]+),([0-9]+)\.([0-9]+)(?::([0-9]+))?\s*(?:\|{1,2})?/g;

/** IAST of GRETIL's mula lines -> text ready for iastToDev. */
function buPrep(s: string): string {
  return s
    .replace(/\(var for [^)]*\)/g, '') // editor's variant-reading note (3.8.8), not mula text
    .replace(/\badd\./g, '') // editor's "add." apparatus (2.1.19, 3.9.26, 4.3.7)
    .replace(/\./g, '') // stray full stops (4.5.15); not mula punctuation
    .replace(/\s--\s/g, ' ') // GRETIL's "--" introduces a quotation; no equivalent in the printed text
    .replace(/[,:;]/g, '') // editorial commas/colons are not part of the mula
    .replace(/[ \t]+/g, ' ');
}

function brihadaranyaka(): UpanishadOut {
  const key = 'brihadaranyaka';
  const raw = fs.readFileSync(path.join(GRETIL, BU_FILE), 'utf-8');
  const lines = raw.slice(raw.indexOf('\n# Text')).split('\n');

  // 1. blocks: from "start brhup A,B.C[-D]" to the first "brhupbh_" line (Shankara's bhashya)
  const blocks: { ref: string; lines: string[] }[] = [];
  let cur: { ref: string; lines: string[] } | null = null;
  for (const l of lines) {
    const m = /^start brhup (\S+)(?: (.*))?$/.exec(l);
    if (m) {
      cur = { ref: m[1], lines: m[2] ? [m[2]] : [] };
      blocks.push(cur);
    } else if (cur) {
      if (l.startsWith('brhupbh_')) cur = null;
      else cur.lines.push(l);
    }
  }
  assert(blocks.length === 386, `brihadaranyaka: expected 386 mula blocks, got ${blocks.length}`);

  // 2. in each block keep the mula paragraphs. Mula uses "|" for danda; the bhashya continuation lines
  //    that follow the mula inside a block use " / " (and never "|").
  const segs: { key: string; text: string }[] = [];
  let dedup = 0;
  let commentaryTails = 0;
  for (const b of blocks) {
    const paras = b.lines.join('\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
    const mulaParas = paras.filter((p) => p.includes('|') && !p.includes(' / '));
    const joined = mulaParas.join('\n\n');
    let last = 0;
    let prevNorm = '';
    const re = new RegExp(BU_MARKER.source, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(joined))) {
      let body = joined.slice(last, m.index).trim();
      // GRETIL prints 3.9.28:7 twice (once with the marker, once as a line group); drop the exact repeat
      const bp = body.split(/\n\s*\n/);
      const normOf = (x: string) => x.replace(/[^\p{L}]/gu, '');
      if (prevNorm && bp.length > 1 && normOf(bp[0]) === prevNorm) {
        body = bp.slice(1).join('\n\n');
        dedup++;
      }
      prevNorm = normOf(body);
      segs.push({ key: `${m[1]}.${m[2]}.${m[3]}`, text: body + ' ||' });
      last = m.index + m[0].length;
    }
    // text after the last marker is either empty, a stray "//", or (3.8.9) the first words of the bhashya
    // that GRETIL printed on the same line; mula never has text after its closing marker.
    const tail = joined.slice(last).trim();
    assert(!tail.includes('|'), `brihadaranyaka block ${b.ref}: mula text after last marker: ${tail.slice(0, 60)}`);
    if (/[^\s/]/.test(tail)) {
      commentaryTails++;
      assert(tail.includes('//'), `brihadaranyaka block ${b.ref}: unexpected tail: ${tail.slice(0, 60)}`);
    }
  }
  assert(commentaryTails === 1, `brihadaranyaka: expected one commentary tail (3.8.9), found ${commentaryTails}`);
  assert(dedup === 1, `brihadaranyaka: expected exactly one duplicated paragraph (3.9.28:7), removed ${dedup}`);

  // 2b. erratum (no second Devanagari/IAST edition of the Brihadaranyaka mula is available locally):
  //     GRETIL prints "hovaca" (short a) in three mula lines (3.8.5, 3.9.13 and one more line of 3.9; in both .txt and .xml);
  //     the same file has 193 occurrences of the correct "hovāca" and the sandhi-less phrase is never "hovaca".
  const hovacaCount = segs.reduce((n, sg) => n + (sg.text.match(/\bhovaca\b/g) ?? []).length, 0);
  const hovacaOk = (raw.match(/hovāca/g) ?? []).length;
  assert(hovacaCount === 3 && hovacaOk > 150, `brihadaranyaka: hovaca erratum: ${hovacaCount} typos, ${hovacaOk} correct forms`);
  for (const sg of segs) sg.text = sg.text.replace(/\bhovaca\b/g, 'hovāca');
  erratumCount += 1;

  // 3. group by mantra (3.9.28 has eight ":n" parts), check numbering, convert
  const order: string[] = [];
  const byRef = new Map<string, string[]>();
  for (const sg of segs) {
    if (!byRef.has(sg.key)) {
      byRef.set(sg.key, []);
      order.push(sg.key);
    }
    byRef.get(sg.key)!.push(sg.text);
  }
  const units: Unit[] = [];
  const brahmanas = new Set<string>();
  let prev = '';
  for (const ref of order) {
    const [a, b, c] = ref.split('.').map(Number);
    const bk = `${a}.${b}`;
    if (bk !== prev) {
      brahmanas.add(bk);
      assert(c === 1, `brihadaranyaka ${ref}: brahmana does not start at mantra 1`);
    } else {
      const pc = Number(units[units.length - 1].ref.split('.')[2]);
      assert(c === pc + 1, `brihadaranyaka ${ref}: numbering gap after ${pc}`);
    }
    prev = bk;
    const dev = byRef
      .get(ref)!
      .map((x) => iastToDev(buPrep(x.replace(/ ?\n ?/g, '\n').trim())))
      .join('\n');
    units.push({
      ref,
      sanskrit: finishUnit(normChars(dev)),
      section: section(['अध्याय', a], ['ब्राह्मण', b]),
    });
  }
  const perAdhyaya = [1, 2, 3, 4, 5, 6].map((a) => [...brahmanas].filter((x) => x.startsWith(`${a}.`)).length);
  assert(perAdhyaya.join(',') === BU_EXPECTED.join(','), `brihadaranyaka: brahmanas per adhyaya ${perAdhyaya.join(',')}`);
  assert(brahmanas.size === 47, `brihadaranyaka: expected 47 brahmanas, got ${brahmanas.size}`);
  assert(units.length === 435, `brihadaranyaka: expected 435 mantras, got ${units.length}`);
  return {
    key,
    name: 'Brihadaranyaka Upanishad',
    source: 'https://gretil.sub.uni-goettingen.de/gretil/corpustei/sa_bRhadAraNyakopaniSadkANva-recension-comm.xml',
    license: 'CC BY-NC-SA 4.0',
    units,
  };
}


const EXTRACTORS: Record<string, () => UpanishadOut> = {
  isha, kena, katha, prashna, mundaka, mandukya, aitareya, shvetashvatara,
  taittiriya,
  chandogya: () => chandogya().out,
  brihadaranyaka,
};

function main() {
  selfTestIast();
  selfTestItrans();
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const rows: string[] = [];
  for (const [key, fn] of Object.entries(EXTRACTORS)) {
    const out = fn();
    fs.writeFileSync(path.join(OUT_DIR, `${key}.json`), JSON.stringify(out, null, 2) + '\n');
    rows.push(`${key}\t${out.units.length}`);
  }
  console.log(rows.join('\n'));
  console.log(`errata applied: ${erratumCount}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
