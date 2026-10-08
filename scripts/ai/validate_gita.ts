/**
 * Validate Gita agent output against scripts/ai/SPEC_GITA.md.
 *
 * Usage: npx tsx scripts/ai/validate_gita.ts [from=1] [to=71]
 */

import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.join(import.meta.dirname, '..');
const from = Number(process.argv[2] ?? 1);
const to = Number(process.argv[3] ?? 71);

const SCRIPT = { gu: /[઀-૿]/g, hi: /[ऀ-ॿ]/g, en: /[A-Za-z]/g } as const;
type Lang = keyof typeof SCRIPT;
const LANGS: Lang[] = ['en', 'gu', 'hi'];

function scriptOk(text: unknown, lang: Lang): boolean {
  if (typeof text !== 'string' || text.trim() === '') return false;
  const count = (re: RegExp) => (text.match(re) ?? []).length;
  const total = count(SCRIPT.gu) + count(SCRIPT.hi) + count(SCRIPT.en) || 1;
  return count(SCRIPT[lang]) / total > (lang === 'en' ? 0.9 : 0.8);
}

let failed = 0;
let missing = 0;
for (let id = from; id <= to; id++) {
  const outPath = path.join(ROOT, 'ai', 'out_gita', `g_${id}.json`);
  if (!fs.existsSync(outPath)) {
    missing++;
    continue;
  }
  const src = JSON.parse(fs.readFileSync(path.join(ROOT, 'extracted', `gita_${id}.json`), 'utf-8'));
  const errs: string[] = [];
  let v: any;
  try {
    v = JSON.parse(fs.readFileSync(outPath, 'utf-8'));
  } catch (e) {
    console.log(`g_${id}: invalid JSON (${(e as Error).message})`);
    failed++;
    continue;
  }
  const tri = (obj: any, name: string) => {
    for (const l of LANGS) if (!scriptOk(obj?.[l], l)) errs.push(`${name}.${l} missing or wrong script`);
  };

  if (v.id !== id) errs.push(`id ${v.id} != ${id}`);
  tri(v.title, 'title');
  if (!Array.isArray(v.verses) || v.verses.length !== src.verses.length) {
    errs.push(`verses: ${v.verses?.length} != source ${src.verses.length}`);
  } else {
    v.verses.forEach((t: any, i: number) => {
      if (t.verse !== src.verses[i].verse) errs.push(`verses[${i}].verse ${t.verse} != ${src.verses[i].verse}`);
      tri(t, `verse ${src.verses[i].verse}`);
      // A translation far shorter than the Sanskrit is likely a summary
      const sa = src.verses[i].sanskrit.length;
      for (const l of LANGS) {
        const ratio = (t[l]?.length ?? 0) / sa;
        if (ratio < 0.6 || ratio > 4) errs.push(`verse ${src.verses[i].verse}.${l} length ratio ${ratio.toFixed(2)}`);
      }
      if (/^(krishna|arjuna|sanjaya|dhritarashtra|the blessed lord)\b[^.]{0,20}\bsaid\b/i.test(t.en ?? '')) {
        errs.push(`verse ${src.verses[i].verse}.en starts with a speaker tag`);
      }
    });
  }
  tri(v.summary, 'summary');
  tri(v.keyTeaching, 'keyTeaching');

  const quiz = v.quiz;
  if (!Array.isArray(quiz) || quiz.length !== 4) errs.push(`quiz: need 4, got ${quiz?.length}`);
  else {
    const tf = quiz.filter((q: any) => q.type === 'true_false');
    if (tf.length !== 2 || quiz.filter((q: any) => q.type === 'mcq').length !== 2) errs.push('quiz: need 2 true_false + 2 mcq');
    if (tf.length && !tf.some((q: any) => q.correctAnswer === 1)) errs.push('quiz: one true_false must be false');
    quiz.forEach((q: any, i: number) => {
      tri(q.question, `quiz[${i}].question`);
      tri(q.explanation, `quiz[${i}].explanation`);
      const want = q.type === 'true_false' ? 2 : 4;
      for (const l of LANGS) {
        if (!Array.isArray(q.options?.[l]) || q.options[l].length !== want) errs.push(`quiz[${i}].options.${l} needs ${want}`);
      }
      if (!(Number.isInteger(q.correctAnswer) && q.correctAnswer >= 0 && q.correctAnswer < want)) {
        errs.push(`quiz[${i}].correctAnswer out of range`);
      }
    });
  }

  if (errs.length) {
    failed++;
    console.log(`g_${id}: ${errs.length} error(s)\n  - ${errs.slice(0, 12).join('\n  - ')}`);
  }
}
console.log(`\nChecked ${to - from + 1 - missing}, failed ${failed}, missing ${missing} (range ${from}-${to})`);
process.exit(failed ? 1 : 0);
