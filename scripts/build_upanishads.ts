/**
 * Build upanishad_[en|gu|hi].json from the planned Sanskrit readings plus agent
 * translations (see scripts/ai/SPEC_UPANISHAD.md), and regenerate the section
 * ranges in constants/upanishadSections.ts and the track total in constants/tracks.ts.
 *
 * Usage: npx tsx scripts/build_upanishads.ts [--mobile ../vachanamrut-mobile]
 *
 * Sanskrit comes only from scripts/extracted/upanishad_readings/ (never from agent output).
 * Fails unless every planned reading has agent output, since reading ids must be contiguous.
 */

import * as fs from 'fs';
import * as path from 'path';

const SCRIPTS = import.meta.dirname;
const WEB_ROOT = path.join(SCRIPTS, '..');
const PLAN_DIR = path.join(SCRIPTS, 'extracted', 'upanishad_readings');
const UPANISHAD_DIR = path.join(SCRIPTS, 'extracted', 'upanishad');
const AI_DIR = path.join(SCRIPTS, 'ai', 'out_upanishad');
const mobileIdx = process.argv.indexOf('--mobile');
const MOBILE_ROOT = mobileIdx > 0 ? path.resolve(process.argv[mobileIdx + 1]) : null;

// Data and constants locations per app
const TARGETS = [
  { data: process.env.BUILD_OUT ?? path.join(WEB_ROOT, 'src', 'data'), constants: path.join(WEB_ROOT, 'src', 'constants') },
  ...(MOBILE_ROOT ? [{ data: path.join(MOBILE_ROOT, 'data'), constants: path.join(MOBILE_ROOT, 'constants') }] : []),
];

const LANGUAGES = ['en', 'gu', 'hi'] as const;
type Lang = (typeof LANGUAGES)[number];

const ORDER = ['isha', 'kena', 'katha', 'prashna', 'mundaka', 'mandukya', 'taittiriya', 'aitareya', 'chandogya', 'brihadaranyaka', 'shvetashvatara'];

const DIGITS: Record<Lang, string> = { en: '0123456789', gu: '૦૧૨૩૪૫૬૭૮૯', hi: '०१२३४५६७८९' };
const localDigits = (s: string, lang: Lang) => s.replace(/\d/g, (d) => DIGITS[lang][Number(d)]);

function refLabel(upanishad: string, from: string, to: string, lang: Lang): string {
  const range = from === to ? from : `${from}–${to}`;
  const unit =
    upanishad === 'taittiriya'
      ? { en: 'Anuvaka', gu: 'અનુવાક', hi: 'अनुवाक' }
      : { en: from === to ? 'Mantra' : 'Mantras', gu: 'મંત્ર', hi: 'मन्त्र' };
  return localDigits(`${unit[lang]} ${range}`, lang);
}

// Section names come from the existing constants file (same 11, same order)
function readSectionNames(constantsDir: string) {
  const src = fs.readFileSync(path.join(constantsDir, 'upanishadSections.ts'), 'utf-8');
  const names = [...src.matchAll(/name: '([^']+)',\s*nameGu: '([^']+)',\s*nameHi: '([^']+)'/g)].map((m) => ({
    en: m[1],
    gu: m[2],
    hi: m[3],
  }));
  if (names.length !== ORDER.length) throw new Error(`expected ${ORDER.length} sections in ${constantsDir}, found ${names.length}`);
  return names;
}

const planFiles = fs.readdirSync(PLAN_DIR).filter((f) => /^u_\d+\.json$/.test(f));
const total = planFiles.length;
const missing = Array.from({ length: total }, (_, i) => i + 1).filter((id) => !fs.existsSync(path.join(AI_DIR, `u_${id}.json`)));
if (missing.length) throw new Error(`${missing.length} readings have no agent output yet (first: ${missing.slice(0, 5).join(', ')})`);

const names = readSectionNames(TARGETS[0].constants);
const sources = Object.fromEntries(
  ORDER.map((k) => [k, JSON.parse(fs.readFileSync(path.join(UPANISHAD_DIR, `${k}.json`), 'utf-8'))]),
);
// Shown at the top of readings containing Brihadaranyaka 6.4 (a conception rite, translated in full)
const RITE_NOTE: Record<Lang, string> = {
  en: 'Note: this passage describes a traditional Vedic rite for conception and childbirth, translated in full.',
  gu: 'નોંધ: આ ભાગમાં ગર્ભાધાન અને જન્મ માટેની પરંપરાગત વૈદિક વિધિનું વર્ણન છે, જેનો પૂર્ણ અનુવાદ આપેલો છે.',
  hi: 'टिप्पणी: इस अंश में गर्भाधान और जन्म के लिए एक पारंपरिक वैदिक विधि का वर्णन है, जिसका पूरा अनुवाद दिया गया है।',
};

const out: Record<Lang, unknown[]> = { en: [], gu: [], hi: [] };
const ranges = new Map<string, [number, number]>();

for (let id = 1; id <= total; id++) {
  const plan = JSON.parse(fs.readFileSync(path.join(PLAN_DIR, `u_${id}.json`), 'utf-8'));
  const ai = JSON.parse(fs.readFileSync(path.join(AI_DIR, `u_${id}.json`), 'utf-8'));
  if (ai.units.length !== plan.units.length) throw new Error(`u_${id}: unit count mismatch; run validate_upanishad.ts`);

  const sectionIndex = ORDER.indexOf(plan.upanishad);
  const [first] = ranges.get(plan.upanishad) ?? [id];
  ranges.set(plan.upanishad, [first, id]);
  const hasRite = plan.upanishad === 'brihadaranyaka' && plan.units.some((u: { ref: string }) => u.ref.startsWith('6.4.'));
  const from = plan.units[0].ref;
  const to = plan.units[plan.units.length - 1].ref;

  for (const lang of LANGUAGES) {
    const dialogue = plan.units.map((u: { sanskrit: string }, i: number) => ({
      speaker: ai.units[i].speaker[lang],
      type: ai.units[i].type,
      sanskrit: u.sanskrit,
      text: ai.units[i][lang],
    }));
    out[lang].push({
      id,
      vachno: id,
      chunkIndex: 0,
      totalChunks: 1,
      prakaran: names[sectionIndex][lang],
      prakaranIndex: sectionIndex + 1,
      prakaranVachno: id - first + 1,
      title: ai.title[lang],
      date: refLabel(plan.upanishad, from, to, lang),
      setting: hasRite ? RITE_NOTE[lang] : '',
      dialogue,
      summary: ai.summary[lang],
      keyTeaching: ai.keyTeaching[lang],
      quiz: ai.quiz.map((q: any, i: number) => ({
        id: `up${id}q${i + 1}`,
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

const sectionsTs = `import type { Section } from '../types';

// Generated by vachanamrut/scripts/build_upanishads.ts — reading ranges follow the
// Sanskrit source; edit the script, not this file.
export const upanishadSections: Section[] = [
${ORDER.map((k, i) => {
  const [a, b] = ranges.get(k)!;
  return `  {
    index: ${i + 1},
    name: '${names[i].en}',
    nameGu: '${names[i].gu}',
    nameHi: '${names[i].hi}',
    totalItems: ${b - a + 1},
    range: [${a}, ${b}],
  },`;
}).join('\n')}
];
`;

const credits = ORDER.map((k) => `${k}: ${sources[k].source} (${sources[k].license})`).join('\n');

for (const t of TARGETS) {
  for (const lang of LANGUAGES) {
    fs.writeFileSync(path.join(t.data, `upanishad_${lang}.json`), JSON.stringify(out[lang], null, 2) + '\n');
  }
  fs.writeFileSync(path.join(t.constants, 'upanishadSections.ts'), sectionsTs);
  const tracksPath = path.join(t.constants, 'tracks.ts');
  const tracks = fs.readFileSync(tracksPath, 'utf-8');
  const updated = tracks.replace(/(sections: upanishadSections,\s*totalReadings: )\d+/, `$1${total}`);
  if (updated === tracks && !tracks.includes(`totalReadings: ${total}`)) throw new Error(`could not update totalReadings in ${tracksPath}`);
  fs.writeFileSync(tracksPath, updated);
  console.log(`Wrote ${total} readings x ${LANGUAGES.length} languages + constants -> ${t.data}`);
}
fs.writeFileSync(path.join(SCRIPTS, 'extracted', 'upanishad_credits.txt'), credits + '\n');
