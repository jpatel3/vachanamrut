/**
 * Group the extracted Upanishad mantras into daily readings.
 *
 * Usage: npx tsx scripts/plan_upanishads.ts
 *
 * Reads scripts/extracted/upanishad/{key}.json (from extract_upanishads.ts) and
 * writes scripts/extracted/upanishad_readings/u_[n].json, one per reading.
 * Readings never span two Upanishads, keep whole sections (khanda / brahmana /
 * valli) together where they fit, and split a section only when it is too long.
 */

import * as fs from 'fs';
import * as path from 'path';

const SCRIPTS = import.meta.dirname;
const IN_DIR = path.join(SCRIPTS, 'extracted', 'upanishad');
const OUT_DIR = path.join(SCRIPTS, 'extracted', 'upanishad_readings');

// Sanskrit characters per reading; ~2x a Gita reading, about ten minutes with translation
const TARGET = 1700;

export const UPANISHADS = [
  { key: 'isha', en: 'Isha Upanishad', gu: 'ઈશ ઉપનિષદ', hi: 'ईश उपनिषद्' },
  { key: 'kena', en: 'Kena Upanishad', gu: 'કેન ઉપનિષદ', hi: 'केन उपनिषद्' },
  { key: 'katha', en: 'Katha Upanishad', gu: 'કઠ ઉપનિષદ', hi: 'कठ उपनिषद्' },
  { key: 'prashna', en: 'Prashna Upanishad', gu: 'પ્રશ્ન ઉપનિષદ', hi: 'प्रश्न उपनिषद्' },
  { key: 'mundaka', en: 'Mundaka Upanishad', gu: 'મુંડક ઉપનિષદ', hi: 'मुण्डक उपनिषद्' },
  { key: 'mandukya', en: 'Mandukya Upanishad', gu: 'માંડૂક્ય ઉપનિષદ', hi: 'माण्डूक्य उपनिषद्' },
  { key: 'taittiriya', en: 'Taittiriya Upanishad', gu: 'તૈત્તિરીય ઉપનિષદ', hi: 'तैत्तिरीय उपनिषद्' },
  { key: 'aitareya', en: 'Aitareya Upanishad', gu: 'ઐતરેય ઉપનિષદ', hi: 'ऐतरेय उपनिषद्' },
  { key: 'chandogya', en: 'Chandogya Upanishad', gu: 'છાંદોગ્ય ઉપનિષદ', hi: 'छान्दोग्य उपनिषद्' },
  { key: 'brihadaranyaka', en: 'Brihadaranyaka Upanishad', gu: 'બૃહદારણ્યક ઉપનિષદ', hi: 'बृहदारण्यक उपनिषद्' },
  { key: 'shvetashvatara', en: 'Shvetashvatara Upanishad', gu: 'શ્વેતાશ્વતર ઉપનિષદ', hi: 'श्वेताश्वतर उपनिषद्' },
] as const;

interface Unit {
  ref: string;
  sanskrit: string;
  section?: string[];
}

export interface PlannedReading {
  id: number;
  upanishad: string;
  units: Unit[];
}

const size = (units: Unit[]) => units.reduce((n, u) => n + u.sanskrit.length, 0);

// Consecutive units sharing the same section path
function sections(units: Unit[]): Unit[][] {
  const out: Unit[][] = [];
  for (const u of units) {
    const key = (u.section ?? []).join('/');
    const last = out[out.length - 1];
    if (last && (last[0].section ?? []).join('/') === key) last.push(u);
    else out.push([u]);
  }
  return out;
}

// Split an oversized section into roughly equal parts at mantra boundaries
function splitSection(units: Unit[]): Unit[][] {
  const parts = Math.max(1, Math.round(size(units) / TARGET));
  const per = size(units) / parts;
  const out: Unit[][] = [[]];
  let acc = 0;
  for (const u of units) {
    if (acc >= per * out.length && out.length < parts && out[out.length - 1].length) out.push([]);
    out[out.length - 1].push(u);
    acc += u.sanskrit.length;
  }
  return out;
}

const plan: PlannedReading[] = [];
for (const up of UPANISHADS) {
  const data = JSON.parse(fs.readFileSync(path.join(IN_DIR, `${up.key}.json`), 'utf-8'));
  let current: Unit[] = [];
  const flush = () => {
    if (current.length) plan.push({ id: plan.length + 1, upanishad: up.key, units: current });
    current = [];
  };
  for (const sec of sections(data.units)) {
    if (size(sec) > TARGET * 1.5) {
      flush();
      for (const part of splitSection(sec)) {
        current = part;
        flush();
      }
      continue;
    }
    if (current.length && size(current) + size(sec) > TARGET * 1.3) flush();
    current.push(...sec);
  }
  flush();
}

fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(OUT_DIR, { recursive: true });
for (const r of plan) fs.writeFileSync(path.join(OUT_DIR, `u_${r.id}.json`), JSON.stringify(r, null, 2) + '\n');

const sizes = plan.map((r) => size(r.units));
console.log(`${plan.length} readings; Sanskrit chars per reading min ${Math.min(...sizes)}, median ${sizes.sort((a, b) => a - b)[sizes.length >> 1]}, max ${Math.max(...sizes)}`);
for (const up of UPANISHADS) console.log(`  ${up.key}: ${plan.filter((r) => r.upanishad === up.key).length}`);
