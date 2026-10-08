/**
 * Validate Upanishad agent output against scripts/ai/SPEC_UPANISHAD.md.
 *
 * Usage: npx tsx scripts/ai/validate_upanishad.ts [from=1] [to=157]
 */

import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.join(import.meta.dirname, '..');
const from = Number(process.argv[2] ?? 1);
const to = Number(process.argv[3] ?? 157);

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
  const outPath = path.join(ROOT, 'ai', 'out_upanishad', `u_${id}.json`);
  if (!fs.existsSync(outPath)) {
    missing++;
    continue;
  }
  const src = JSON.parse(fs.readFileSync(path.join(ROOT, 'extracted', 'upanishad_readings', `u_${id}.json`), 'utf-8'));
  const errs: string[] = [];
  let v: any;
  try {
    v = JSON.parse(fs.readFileSync(outPath, 'utf-8'));
  } catch (e) {
    console.log(`u_${id}: invalid JSON (${(e as Error).message})`);
    failed++;
    continue;
  }
  const tri = (obj: any, name: string) => {
    for (const l of LANGS) if (!scriptOk(obj?.[l], l)) errs.push(`${name}.${l} missing or wrong script`);
  };

  if (v.id !== id) errs.push(`id ${v.id} != ${id}`);
  tri(v.title, 'title');
  if (!Array.isArray(v.units) || v.units.length !== src.units.length) {
    errs.push(`units: ${v.units?.length} != source ${src.units.length}`);
  } else {
    v.units.forEach((t: any, i: number) => {
      const ref = src.units[i].ref;
      if (t.ref !== ref) errs.push(`units[${i}].ref ${t.ref} != ${ref}`);
      tri(t, `unit ${ref}`);
      tri(t.speaker, `unit ${ref}.speaker`);
      if (!['narrative', 'question', 'answer'].includes(t.type)) errs.push(`unit ${ref}.type invalid`);
      // A translation far shorter than the Sanskrit is likely a summary
      const sa = src.units[i].sanskrit.length;
      for (const l of LANGS) {
        const ratio = (t[l]?.length ?? 0) / sa;
        const chant = /[०-९]/.test(src.units[i].sanskrit); // sung syllables (३, ३२१११) have no translation
        if (sa > 40 && !chant && (ratio < 0.6 || ratio > 4)) errs.push(`unit ${ref}.${l} length ratio ${ratio.toFixed(2)}`);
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
    console.log(`u_${id}: ${errs.length} error(s)\n  - ${errs.slice(0, 12).join('\n  - ')}`);
  }
}
console.log(`\nChecked ${to - from + 1 - missing}, failed ${failed}, missing ${missing} (range ${from}-${to})`);
process.exit(failed ? 1 : 0);
