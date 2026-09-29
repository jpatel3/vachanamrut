/**
 * Build vachanamrut_[en|gu|hi].json from the verbatim Gujarati source plus the
 * agent-produced translations/summaries/quizzes (see scripts/ai/SPEC.md).
 *
 * Usage: npx tsx scripts/build_vachanamrut.ts [--mobile ../vachanamrut-mobile/data]
 *
 * Gujarati dialogue text comes only from scripts/extracted/ (never from agent output).
 * Vachanamruts without agent output yet are skipped with a warning.
 */

import * as fs from 'fs';
import * as path from 'path';

const SCRIPTS = import.meta.dirname;
const EXTRACTED_DIR = path.join(SCRIPTS, 'extracted');
const AI_DIR = path.join(SCRIPTS, 'ai', 'out');
// BUILD_OUT overrides the destination (e.g. for a dry run)
const OUTPUT_DIRS = [process.env.BUILD_OUT ?? path.join(SCRIPTS, '..', 'src', 'data')];
const mobileIdx = process.argv.indexOf('--mobile');
if (mobileIdx > 0) OUTPUT_DIRS.push(path.resolve(process.argv[mobileIdx + 1]));

const LANGUAGES = ['en', 'gu', 'hi'] as const;
type Lang = (typeof LANGUAGES)[number];
const TOTAL_VACHANAMRUTS = 273;

const PRAKARANS = [
  { index: 1, en: 'Gadhada I', gu: 'ગઢડા પ્રથમ', hi: 'गढ़डा प्रथम', range: [1, 78] },
  { index: 2, en: 'Sarangpur', gu: 'સારંગપુર', hi: 'सारंगपुर', range: [79, 96] },
  { index: 3, en: 'Kariyani', gu: 'કારિયાણી', hi: 'कारियाणी', range: [97, 108] },
  { index: 4, en: 'Loya', gu: 'લોયા', hi: 'लोया', range: [109, 126] },
  { index: 5, en: 'Panchala', gu: 'પંચાળા', hi: 'पंचाला', range: [127, 133] },
  { index: 6, en: 'Gadhada II', gu: 'ગઢડા મધ્ય', hi: 'गढ़डा मध्य', range: [134, 200] },
  { index: 7, en: 'Vartal', gu: 'વરતાલ', hi: 'वरताल', range: [201, 220] },
  { index: 8, en: 'Amdavad', gu: 'અમદાવાદ', hi: 'अहमदाबाद', range: [221, 223] },
  { index: 9, en: 'Gadhada III', gu: 'ગઢડા અંત્ય', hi: 'गढ़डा अंत्य', range: [224, 262] },
  { index: 10, en: 'Supplementary', gu: 'અનુવૃત્તિ', hi: 'अनुवृत्ति', range: [263, 273] },
] as const;

type Tri = Record<Lang, string>;

interface AiOutput {
  vachno: number;
  title: Omit<Tri, 'gu'>;
  date: Tri;
  paragraphs: { speaker: Tri; type: 'narrative' | 'question' | 'answer'; en: string; hi: string }[];
  summary: Tri;
  keyTeaching: Tri;
  quiz: {
    type: 'true_false' | 'mcq';
    difficulty: 'easy' | 'medium';
    correctAnswer: number;
    question: Tri;
    options: Record<Lang, string[]>;
    explanation: Tri;
  }[];
}

function countWords(texts: string[]): number {
  return texts.join(' ').split(/\s+/).filter(Boolean).length;
}

const out: Record<Lang, unknown[]> = { en: [], gu: [], hi: [] };
const skipped: number[] = [];

for (let n = 1; n <= TOTAL_VACHANAMRUTS; n++) {
  const aiPath = path.join(AI_DIR, `v_${n}.json`);
  if (!fs.existsSync(aiPath)) {
    skipped.push(n);
    continue;
  }
  const src = JSON.parse(fs.readFileSync(path.join(EXTRACTED_DIR, `gu_${n}.json`), 'utf-8'));
  const ai: AiOutput = JSON.parse(fs.readFileSync(aiPath, 'utf-8'));
  if (ai.paragraphs.length !== src.paragraphs.length) {
    throw new Error(`v_${n}: ${ai.paragraphs.length} paragraphs vs source ${src.paragraphs.length}; run validate_ai.ts`);
  }
  const prakaran = PRAKARANS.find((p) => n >= p.range[0] && n <= p.range[1])!;

  for (const lang of LANGUAGES) {
    const text = (i: number) => (lang === 'gu' ? src.paragraphs[i] : ai.paragraphs[i][lang]);
    const all = src.paragraphs.map((_: string, i: number) => text(i));
    // Opening scene becomes the "setting" box; the rest is the dialogue
    const hasSetting = ai.paragraphs[0].type === 'narrative' && ai.paragraphs.length > 1;
    const start = hasSetting ? 1 : 0;

    out[lang].push({
      id: n,
      vachno: n,
      chunkIndex: 0,
      totalChunks: 1,
      prakaran: prakaran[lang],
      prakaranIndex: prakaran.index,
      prakaranVachno: n - prakaran.range[0] + 1,
      title: lang === 'gu' ? src.title : ai.title[lang],
      date: ai.date[lang],
      setting: hasSetting ? all[0] : '',
      dialogue: ai.paragraphs.slice(start).map((p, i) => ({
        speaker: p.speaker[lang],
        type: p.type,
        text: all[start + i],
      })),
      summary: ai.summary[lang],
      keyTeaching: ai.keyTeaching[lang],
      quiz: ai.quiz.map((q, i) => ({
        id: `g${prakaran.index}v${n - prakaran.range[0] + 1}q${i + 1}`,
        type: q.type,
        question: q.question[lang],
        options: q.options[lang],
        correctAnswer: q.correctAnswer,
        explanation: q.explanation[lang],
        difficulty: q.difficulty,
      })),
      wordCount: countWords(all),
    });
  }
}

for (const dir of OUTPUT_DIRS) {
  for (const lang of LANGUAGES) {
    fs.writeFileSync(path.join(dir, `vachanamrut_${lang}.json`), JSON.stringify(out[lang], null, 2) + '\n');
  }
  console.log(`Wrote ${out.en.length} readings x ${LANGUAGES.length} languages -> ${dir}`);
}
if (skipped.length) {
  console.warn(`Skipped ${skipped.length} without agent output (first: ${skipped.slice(0, 5).join(', ')})`);
}
