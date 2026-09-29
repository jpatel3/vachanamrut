/**
 * Validate agent output against scripts/ai/SPEC.md.
 *
 * Usage: npx tsx scripts/ai/validate_ai.ts [from=1] [to=273]
 */

import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.join(import.meta.dirname, '..');
const from = Number(process.argv[2] ?? 1);
const to = Number(process.argv[3] ?? 273);

const GU = /[઀-૿]/g;
const HI = /[ऀ-ॿ]/g;
const LAT = /[A-Za-z]/g;

type Tri = { gu?: string; en?: string; hi?: string };

function scriptOk(text: unknown, lang: 'gu' | 'en' | 'hi'): boolean {
  if (typeof text !== 'string' || text.trim() === '') return false;
  const gu = (text.match(GU) ?? []).length;
  const hi = (text.match(HI) ?? []).length;
  const lat = (text.match(LAT) ?? []).length;
  const total = gu + hi + lat || 1;
  if (lang === 'gu') return gu / total > 0.8;
  if (lang === 'hi') return hi / total > 0.8;
  return lat / total > 0.9;
}

let failed = 0;
let missing = 0;
for (let n = from; n <= to; n++) {
  const outPath = path.join(ROOT, 'ai', 'out', `v_${n}.json`);
  if (!fs.existsSync(outPath)) {
    missing++;
    continue;
  }
  const errs: string[] = [];
  const src = JSON.parse(fs.readFileSync(path.join(ROOT, 'extracted', `gu_${n}.json`), 'utf-8'));
  let v: any;
  try {
    v = JSON.parse(fs.readFileSync(outPath, 'utf-8'));
  } catch (e) {
    console.log(`v_${n}: invalid JSON (${(e as Error).message})`);
    failed++;
    continue;
  }

  const tri = (obj: Tri | undefined, name: string, langs: ('gu' | 'en' | 'hi')[] = ['gu', 'en', 'hi'], allowEmpty = false) => {
    for (const l of langs) {
      const t = obj?.[l];
      if (allowEmpty && t === '') continue;
      if (!scriptOk(t, l)) errs.push(`${name}.${l} missing or wrong script`);
    }
  };

  if (v.vachno !== n) errs.push(`vachno ${v.vachno} != ${n}`);
  tri(v.title, 'title', ['en', 'hi']);
  tri(v.date, 'date', ['gu', 'en', 'hi'], true);
  if (/\b1[89]\d\d\b.*\b(January|February|March|April|May|June|July|August|September|October|November|December)\b|\(\w+ \d+, \d{4}\)/.test(v.date?.en ?? '')) {
    errs.push('date.en contains a Gregorian date');
  }

  const paras = v.paragraphs;
  if (!Array.isArray(paras) || paras.length !== src.paragraphs.length) {
    errs.push(`paragraphs: ${paras?.length} != source ${src.paragraphs.length}`);
  } else {
    paras.forEach((p: any, i: number) => {
      tri(p.speaker, `paragraphs[${i}].speaker`);
      if (!['narrative', 'question', 'answer'].includes(p.type)) errs.push(`paragraphs[${i}].type invalid`);
      tri({ en: p.en, hi: p.hi }, `paragraphs[${i}]`, ['en', 'hi']);
      // Translation must be roughly as long as the source (catches summarizing)
      const srcLen = src.paragraphs[i].length;
      for (const l of ['en', 'hi'] as const) {
        const ratio = (p[l]?.length ?? 0) / srcLen;
        if (srcLen > 200 && (ratio < 0.55 || ratio > 2.2)) {
          errs.push(`paragraphs[${i}].${l} length ratio ${ratio.toFixed(2)} (summarized or padded?)`);
        }
      }
    });
  }

  tri(v.summary, 'summary');
  tri(v.keyTeaching, 'keyTeaching');

  const quiz = v.quiz;
  if (!Array.isArray(quiz) || quiz.length !== 4) {
    errs.push(`quiz: need 4 questions, got ${quiz?.length}`);
  } else {
    const tf = quiz.filter((q: any) => q.type === 'true_false');
    const mcq = quiz.filter((q: any) => q.type === 'mcq');
    if (tf.length !== 2 || mcq.length !== 2) errs.push('quiz: need 2 true_false + 2 mcq');
    if (tf.length && !tf.some((q: any) => q.correctAnswer === 1)) errs.push('quiz: at least one true_false must be false');
    quiz.forEach((q: any, i: number) => {
      tri(q.question, `quiz[${i}].question`);
      tri(q.explanation, `quiz[${i}].explanation`);
      const want = q.type === 'true_false' ? 2 : 4;
      for (const l of ['gu', 'en', 'hi'] as const) {
        const opts = q.options?.[l];
        if (!Array.isArray(opts) || opts.length !== want) errs.push(`quiz[${i}].options.${l} needs ${want}`);
        else if (q.type === 'mcq' && !opts.every((o: string) => scriptOk(o, l) || /^[\d\s.,-]+$/.test(o))) {
          errs.push(`quiz[${i}].options.${l} wrong script`);
        }
      }
      if (!(Number.isInteger(q.correctAnswer) && q.correctAnswer >= 0 && q.correctAnswer < want)) {
        errs.push(`quiz[${i}].correctAnswer out of range`);
      }
    });
  }

  if (errs.length) {
    failed++;
    console.log(`v_${n}: ${errs.length} error(s)\n  - ${errs.slice(0, 12).join('\n  - ')}`);
  }
}

const checked = to - from + 1 - missing;
console.log(`\nChecked ${checked}, failed ${failed}, missing ${missing} (range ${from}-${to})`);
process.exit(failed ? 1 : 0);
