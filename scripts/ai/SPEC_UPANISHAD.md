# Upanishad translation spec (for translation agents)

Input: `scripts/extracted/upanishad_readings/u_{id}.json` — one reading: `upanishad`
(key) and `units`, each with `ref` (traditional reference, e.g. "1.2.23"), `sanskrit`
(Devanagari) and `section`. The Sanskrit is scripture. **Never edit it**; the build
copies it verbatim. (Brihadaranyaka text keeps its source's word-separated spelling,
e.g. "सद् गमय" — that is intentional.)

Output: `scripts/ai/out_upanishad/u_{id}.json`, exactly this shape:

```json
{
  "id": 4,
  "title": { "en": "...", "gu": "...", "hi": "..." },
  "units": [
    { "ref": "1.1.1", "speaker": { "en": "...", "gu": "...", "hi": "..." },
      "type": "narrative", "en": "...", "gu": "...", "hi": "..." }
  ],
  "summary": { "gu": "...", "en": "...", "hi": "..." },
  "keyTeaching": { "gu": "...", "en": "...", "hi": "..." },
  "quiz": [ ...exactly as in scripts/ai/SPEC.md (2 true_false + 2 mcq, all three languages)... ]
}
```

## Rules

**units** — one entry per input unit, same order and `ref`.
- `en`, `gu`, `hi`: a faithful, complete translation of that unit from the Sanskrit
  into natural prose in each language — every sentence and clause, no summarizing,
  no commentary, no doctrinal gloss, no sectarian interpretation, nothing in
  parentheses except the literal meaning of a name/epithet the text uses. Where the
  text is cryptic, translate what it says; do not explain it.
- Translate each language directly from the Sanskrit (Gujarati is not a translation
  of the English). Gujarati in Gujarati script, Hindi in Devanagari, dignified register.
- Keep key terms transliterated where no good equivalent exists (Brahman, atman,
  prana, Om, yajna, tapas, rita, satya, vidya, avidya, purusha, deva, rishi, saman,
  udgitha, prajapati); in gu/hi use the native word.
- Do not copy any published translation; translate yourself. Do not browse the web.

**speaker / type** — who speaks the unit, as shown by the text itself:
- If the unit is a character's words (e.g. Yama, Nachiketa, Uddalaka Aruni,
  Shvetaketu, Yajnavalkya, Maitreyi, Janaka, Pippalada, Sanatkumara, Narada,
  Prajapati, Indra, Virochana, Satyakama, Raikva, Brighu, Varuna, Gargi, Ushasta),
  use that character. Use consistent names across the reading.
- Otherwise (the Upanishad's own voice, narration, or verses not assigned to a
  character) use the narrator: en "Narrator", gu "વર્ણનકાર", hi "कथावाचक".
- `type`: `question` (asks), `answer` (a teacher's reply / teaching), or `narrative`.

**title** — short title for this reading in each language. **summary** (2–3
sentences) / **keyTeaching** (one sentence) — in each language, written natively.

**quiz** — same rules as `scripts/ai/SPEC.md` (2 `true_false` easy with the fixed
options, at least one false; 2 `mcq` medium with 4 options; answerable from this reading).

No Markdown inside strings.

## Check your work

`PATH=~/.nvm/versions/node/v20.18.0/bin:$PATH npx tsx scripts/ai/validate_upanishad.ts <from> <to>`
from `vachanamrut/`. Fix every error it reports.
