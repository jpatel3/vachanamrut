/**
 * Extract the original Gujarati Vachanamrut text, verbatim, one entry per paragraph.
 *
 * Usage: npx tsx scripts/extract_gu.ts
 *
 * Reads scripts/raw/gu_[1-273].html (from scrape_vachanamrut.ts with LANGS=gu)
 * and writes scripts/extracted/gu_[n].json. Footnote markers (<sup>) are removed;
 * the text is otherwise untouched. The opening invocation verse (<cite>) is skipped.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as cheerio from 'cheerio';

const RAW_DIR = path.join(import.meta.dirname, 'raw');
const OUT_DIR = path.join(import.meta.dirname, 'extracted');
const TOTAL_VACHANAMRUTS = 273;

export interface ExtractedGu {
  vachno: number;
  secno: number;
  place: string;
  title: string;
  paragraphs: string[];
  /** Indices in paragraphs that are quoted Sanskrit verses */
  verseIndices: number[];
  wordCount: number;
}

function extract(vachno: number): ExtractedGu {
  const html = fs.readFileSync(path.join(RAW_DIR, `gu_${vachno}.html`), 'utf-8');
  const $ = cheerio.load(html);
  $('sup').remove();

  const meta = html.match(/var\s+vach\s*=\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
  const field = (k: string) => meta.match(new RegExp(`\\b${k}\\s*:\\s*'([^']*)'`))?.[1] ?? '';
  const num = (k: string) => Number(meta.match(new RegExp(`\\b${k}\\s*:\\s*(\\d+)`))?.[1] ?? 0);

  // Paragraphs and quoted verses (<cite>) in document order. A <cite> before the
  // first <p> is the standard opening invocation and is skipped.
  const paragraphs: string[] = [];
  const verseIndices: number[] = [];
  let seenParagraph = false;
  $('#vach_text .main-content')
    .find('p, cite')
    .each((_, el) => {
      const isVerse = el.tagName === 'cite';
      if (isVerse && !seenParagraph) return;
      if (isVerse && $(el).parents('p').length) return; // inline quote, already in its <p>
      $(el).find('br').replaceWith('\n');
      const text = isVerse
        ? $(el).text().split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')
        : $(el).text().replace(/\s+/g, ' ').trim();
      if (!text) return;
      if (isVerse) verseIndices.push(paragraphs.length);
      else seenParagraph = true;
      paragraphs.push(text);
    });

  if (paragraphs.length === 0) throw new Error(`no paragraphs in gu_${vachno}`);

  return {
    vachno,
    secno: num('secno'),
    place: field('place'),
    title: $('#vach_text h1.title_gu').first().text().trim() || field('title'),
    paragraphs,
    verseIndices,
    wordCount: paragraphs.join(' ').split(/\s+/).length,
  };
}

fs.mkdirSync(OUT_DIR, { recursive: true });
let words = 0;
for (let n = 1; n <= TOTAL_VACHANAMRUTS; n++) {
  const e = extract(n);
  words += e.wordCount;
  fs.writeFileSync(path.join(OUT_DIR, `gu_${n}.json`), JSON.stringify(e, null, 2) + '\n');
}
console.log(`Extracted ${TOTAL_VACHANAMRUTS} Vachanamruts, ${words} words -> ${OUT_DIR}`);
