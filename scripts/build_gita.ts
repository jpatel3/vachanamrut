/**
 * Build gita_[en|gu|hi].json from the Sanskrit source plus agent translations
 * (see scripts/ai/SPEC_GITA.md).
 *
 * Usage: npx tsx scripts/build_gita.ts [--mobile ../vachanamrut-mobile/data]
 *
 * Sanskrit and speakers come only from scripts/extracted/ (never from agent output).
 * Readings without agent output yet are skipped with a warning.
 */

import * as fs from 'fs';
import * as path from 'path';
import { gitaChapters } from '../src/constants/gitaChapters';

const SCRIPTS = import.meta.dirname;
const EXTRACTED_DIR = path.join(SCRIPTS, 'extracted');
const AI_DIR = path.join(SCRIPTS, 'ai', 'out_gita');
const OUTPUT_DIRS = [process.env.BUILD_OUT ?? path.join(SCRIPTS, '..', 'src', 'data')];
const mobileIdx = process.argv.indexOf('--mobile');
if (mobileIdx > 0) OUTPUT_DIRS.push(path.resolve(process.argv[mobileIdx + 1]));

const LANGUAGES = ['en', 'gu', 'hi'] as const;
type Lang = (typeof LANGUAGES)[number];
type Tri = Record<Lang, string>;
const TOTAL_READINGS = 71;

const SPEAKERS: Record<string, Tri> = {
  dhritarashtra: { en: 'Dhritarashtra', gu: 'ધૃતરાષ્ટ્ર', hi: 'धृतराष्ट्र' },
  sanjaya: { en: 'Sanjaya', gu: 'સંજય', hi: 'संजय' },
  arjuna: { en: 'Arjuna', gu: 'અર્જુન', hi: 'अर्जुन' },
  krishna: { en: 'Krishna', gu: 'કૃષ્ણ', hi: 'कृष्ण' },
};
// Krishna teaches, Arjuna asks, the narrators narrate
const SPEAKER_TYPE: Record<string, 'question' | 'answer' | 'narrative'> = {
  dhritarashtra: 'question',
  sanjaya: 'narrative',
  arjuna: 'question',
  krishna: 'answer',
};

const DIGITS: Record<Lang, string> = { en: '0123456789', gu: '૦૧૨૩૪૫૬૭૮૯', hi: '०१२३४५६७८९' };
const localDigits = (s: string, lang: Lang) => s.replace(/\d/g, (d) => DIGITS[lang][Number(d)]);

function verseLabel(chapter: number, from: number, to: number, lang: Lang): string {
  const range = from === to ? `${from}` : `${from}-${to}`;
  const label = {
    en: `Chapter ${chapter}, ${from === to ? 'Verse' : 'Verses'} ${range}`,
    gu: `અધ્યાય ${chapter}, શ્લોક ${range}`,
    hi: `अध्याय ${chapter}, श्लोक ${range}`,
  }[lang];
  return localDigits(label, lang);
}

const out: Record<Lang, unknown[]> = { en: [], gu: [], hi: [] };
const skipped: number[] = [];

for (let id = 1; id <= TOTAL_READINGS; id++) {
  const aiPath = path.join(AI_DIR, `g_${id}.json`);
  if (!fs.existsSync(aiPath)) {
    skipped.push(id);
    continue;
  }
  const src = JSON.parse(fs.readFileSync(path.join(EXTRACTED_DIR, `gita_${id}.json`), 'utf-8'));
  const ai = JSON.parse(fs.readFileSync(aiPath, 'utf-8'));
  if (ai.verses.length !== src.verses.length) throw new Error(`g_${id}: verse count mismatch; run validate_gita.ts`);

  const chapter = gitaChapters[src.chapter - 1];
  const from = src.verses[0].verse;
  const to = src.verses[src.verses.length - 1].verse;
  const prakaranVachno = id - chapter.range[0] + 1;

  for (const lang of LANGUAGES) {
    const dialogue = src.verses.map((v: { speaker: string; sanskrit: string }, i: number) => ({
      speaker: SPEAKERS[v.speaker][lang],
      type: SPEAKER_TYPE[v.speaker],
      sanskrit: v.sanskrit,
      text: ai.verses[i][lang],
    }));
    out[lang].push({
      id,
      vachno: id,
      chunkIndex: 0,
      totalChunks: 1,
      prakaran: lang === 'en' ? chapter.name : lang === 'gu' ? chapter.nameGu : chapter.nameHi,
      prakaranIndex: chapter.index,
      prakaranVachno,
      title: ai.title[lang],
      date: verseLabel(src.chapter, from, to, lang),
      setting: '',
      dialogue,
      summary: ai.summary[lang],
      keyTeaching: ai.keyTeaching[lang],
      quiz: ai.quiz.map((q: any, i: number) => ({
        id: `gita${id}q${i + 1}`,
        type: q.type,
        question: q.question[lang],
        options: q.options[lang],
        correctAnswer: q.correctAnswer,
        explanation: q.explanation[lang],
        difficulty: q.difficulty,
      })),
      wordCount: dialogue.map((d: { text: string }) => d.text).join(' ').split(/\s+/).length,
    });
  }
}

for (const dir of OUTPUT_DIRS) {
  for (const lang of LANGUAGES) {
    fs.writeFileSync(path.join(dir, `gita_${lang}.json`), JSON.stringify(out[lang], null, 2) + '\n');
  }
  console.log(`Wrote ${out.en.length} readings x ${LANGUAGES.length} languages -> ${dir}`);
}
if (skipped.length) console.warn(`Skipped ${skipped.length} without agent output (first: ${skipped.slice(0, 5).join(', ')})`);
