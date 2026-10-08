/**
 * Extract the Sanskrit Bhagavad Gita into the app's 71 readings.
 *
 * Usage: npx tsx scripts/extract_gita.ts
 *
 * Source: scripts/raw_sa/gita_verse.json from github.com/gita/gita (Unlicense);
 * only the Sanskrit `text` field is used. Reading boundaries come from the
 * existing readings' "Chapter N, Verses a-b" so reading ids are unchanged.
 * Writes scripts/extracted/gita_[1-71].json.
 */

import * as fs from 'fs';
import * as path from 'path';

const SCRIPTS = import.meta.dirname;
const SRC = path.join(SCRIPTS, 'raw_sa', 'gita_verse.json');
const READINGS = path.join(SCRIPTS, '..', 'src', 'data', 'gita_en.json');
const OUT_DIR = path.join(SCRIPTS, 'extracted');

export const GITA_SPEAKERS = {
  dhritarashtra: { en: 'Dhritarashtra', gu: 'ધૃતરાષ્ટ્ર', hi: 'धृतराष्ट्र' },
  sanjaya: { en: 'Sanjaya', gu: 'સંજય', hi: 'संजय' },
  arjuna: { en: 'Arjuna', gu: 'અર્જુન', hi: 'अर्जुन' },
  krishna: { en: 'Krishna', gu: 'કૃષ્ણ', hi: 'कृष्ण' },
} as const;
type SpeakerKey = keyof typeof GITA_SPEAKERS;

// "X उवाच" at the start of a verse changes the speaker
const SPEAKER_LINES: [RegExp, SpeakerKey][] = [
  [/^धृतराष्ट्र उवाच/, 'dhritarashtra'],
  [/^स(?:ञ्|ं)जय उवाच/, 'sanjaya'],
  [/^अर्जुन उवाच/, 'arjuna'],
  [/^श्री\s?भगवानुवाच/, 'krishna'],
];

interface SourceVerse {
  chapter_number: string;
  verse_number: string;
  text: string;
}

export interface ExtractedGita {
  id: number;
  chapter: number;
  verses: { verse: number; speaker: SpeakerKey; sanskrit: string }[];
}

// Known errors in the source text, checked against standard editions
const ERRATA: Record<string, [string, string]> = {
  '17.25': ['क्रियन्ते मोक्षकाङ्क्षि।', 'क्रियन्ते मोक्षकाङ्क्षिभिः।'],
};

const source: SourceVerse[] = JSON.parse(fs.readFileSync(SRC, 'utf-8'));
const readings: { id: number; date: string }[] = JSON.parse(fs.readFileSync(READINGS, 'utf-8'));

// Walk all verses in order so the speaker carries across reading boundaries
let speaker: SpeakerKey = 'dhritarashtra';
const verses = new Map<string, { speaker: SpeakerKey; sanskrit: string }>();
for (const v of source) {
  let text = v.text.trim();
  const fix = ERRATA[`${v.chapter_number}.${v.verse_number}`];
  if (fix) {
    if (!text.includes(fix[0])) throw new Error(`erratum for ${v.chapter_number}.${v.verse_number} no longer matches`);
    text = text.replace(fix[0], fix[1]);
  }
  for (const [re, key] of SPEAKER_LINES) {
    if (re.test(text)) {
      speaker = key;
      text = text.replace(re, '').trim();
    }
  }
  const sanskrit = text
    .replace(/[।|]{1,2}\s*\d+\.\d+\s*[।|]{0,2}/g, '॥') // trailing "।।1.2।।" (or "।।18.78।") → ॥
    .replace(/।(?=\S)/g, '।\n') // some verses lack the break between halves
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');
  verses.set(`${v.chapter_number}.${v.verse_number}`, { speaker, sanskrit });
}

fs.mkdirSync(OUT_DIR, { recursive: true });
let count = 0;
for (const r of readings) {
  const m = r.date.match(/^Chapters? (\d+), Verses? (\d+)(?:-(\d+))?$/);
  if (!m) throw new Error(`reading ${r.id}: cannot parse "${r.date}"`);
  const chapter = Number(m[1]);
  const [from, to] = [Number(m[2]), Number(m[3] ?? m[2])];
  const out: ExtractedGita = { id: r.id, chapter, verses: [] };
  for (let n = from; n <= to; n++) {
    const v = verses.get(`${chapter}.${n}`);
    if (!v) throw new Error(`missing verse ${chapter}.${n}`);
    out.verses.push({ verse: n, ...v });
    count++;
  }
  fs.writeFileSync(path.join(OUT_DIR, `gita_${r.id}.json`), JSON.stringify(out, null, 2) + '\n');
}
console.log(`Extracted ${readings.length} readings, ${count} verses -> ${OUT_DIR}`);
