# Bhagavad Gita translation spec (for translation agents)

Input: `scripts/extracted/gita_{id}.json` — one reading: its chapter and verses, each
with `verse` (number), `speaker` (already decided — do not change), and `sanskrit`
(the verse in Devanagari). The Sanskrit is scripture. **Never edit it**; the build
copies it into the app verbatim.

Output: `scripts/ai/out_gita/g_{id}.json`, exactly this shape:

```json
{
  "id": 1,
  "title": { "en": "...", "gu": "...", "hi": "..." },
  "verses": [
    { "verse": 1, "en": "...", "gu": "...", "hi": "..." }
  ],
  "summary": { "gu": "...", "en": "...", "hi": "..." },
  "keyTeaching": { "gu": "...", "en": "...", "hi": "..." },
  "quiz": [ ...exactly as in scripts/ai/SPEC.md (2 true_false + 2 mcq, all three languages)... ]
}
```

## Rules

**verses** — one entry per input verse, same order and `verse` numbers.
- `en`, `gu`, `hi`: a faithful, complete translation of that verse from the Sanskrit
  into natural prose in each language. Translate what the verse says — every
  clause, every epithet's meaning — without commentary, interpretation, sectarian
  gloss or added explanation. Do not merge or split verses. Do not include the
  speaker ("Krishna said") — the app shows the speaker separately.
- Translate each language directly from the Sanskrit (Gujarati is not a translation
  of the English). Gujarati in Gujarati script, Hindi in Devanagari, natural and
  dignified, the register of a careful scripture translation.
- Proper names and epithets: keep the name and render its sense where the verse
  plays on it, e.g. "O Partha (son of Pritha)" the first time in a reading, then
  "O Partha". Keep key terms transliterated where they have no good equivalent
  (dharma, yoga, karma, atman, Brahman, guna, sattva, rajas, tamas, prakriti,
  purusha, yajna, samadhi, moksha) — in gu/hi use the native word (ધર્મ / धर्म …).
- Do not copy any published translation; translate yourself. Do not browse the web.

**title** — a short title for this group of verses (what they are about), in each language.

**summary** (2–3 sentences) / **keyTeaching** (one sentence) — in each language, written natively.

**quiz** — same rules as `scripts/ai/SPEC.md` (2 `true_false` easy with the fixed
options, at least one false; 2 `mcq` medium with 4 options; answerable from these verses).

No Markdown inside strings.

## Check your work

`PATH=~/.nvm/versions/node/v20.18.0/bin:$PATH npx tsx scripts/ai/validate_gita.ts <from> <to>`
from `vachanamrut/`. Fix every error it reports.
