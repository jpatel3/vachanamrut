import type { Language } from '../types';

// Apple ships no Gujarati voice, so Gujarati is read by the Hindi voice after
// converting the script. The Gujarati (U+0A80–0AFF) and Devanagari (U+0900–097F)
// blocks are parallel, so each letter maps one-to-one and string offsets used
// for word highlighting stay valid.
const GU_START = 0x0a80;
const GU_END = 0x0aff;
const GU_TO_DEVANAGARI = 0x0a80 - 0x0900;

export function gujaratiToDevanagari(text: string): string {
  let out = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    out += cp >= GU_START && cp <= GU_END ? String.fromCodePoint(cp - GU_TO_DEVANAGARI) : ch;
  }
  return out;
}

/**
 * Language whose voice reads the given content language, and how to prepare the
 * text. Gujarati falls back to the Hindi voice only when no Gujarati voice exists.
 */
export function speechFor(
  lang: Language,
  hasNativeVoice: boolean,
): { voiceLang: Language; prepare: (text: string) => string } {
  if (lang === 'gu' && !hasNativeVoice) return { voiceLang: 'hi', prepare: gujaratiToDevanagari };
  return { voiceLang: lang, prepare: (text) => text };
}
