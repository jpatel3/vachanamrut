# Vachanamrut enrichment spec (for translation agents)

Input: `scripts/extracted/gu_{n}.json` — the original Gujarati Vachanamrut, one
string per paragraph. This Gujarati text is scripture. **Never edit, shorten or
"correct" it**; it is copied into the app verbatim by the build script.

Output: `scripts/ai/out/v_{n}.json`, one file per Vachanamrut, UTF-8, exactly this shape:

```json
{
  "vachno": 1,
  "title": { "en": "...", "hi": "..." },
  "date": { "gu": "...", "en": "...", "hi": "..." },
  "paragraphs": [
    { "speaker": { "gu": "...", "en": "...", "hi": "..." }, "type": "narrative", "en": "...", "hi": "..." }
  ],
  "summary": { "gu": "...", "en": "...", "hi": "..." },
  "keyTeaching": { "gu": "...", "en": "...", "hi": "..." },
  "quiz": [
    {
      "type": "true_false",
      "difficulty": "easy",
      "correctAnswer": 1,
      "question": { "gu": "...", "en": "...", "hi": "..." },
      "options": { "gu": ["સાચું", "ખોટું"], "en": ["True", "False"], "hi": ["सही", "गलत"] },
      "explanation": { "gu": "...", "en": "...", "hi": "..." }
    }
  ]
}
```

## Rules

**paragraphs** — exactly one entry per source paragraph, same order, same count.
- `en` / `hi`: a complete, faithful translation of that Gujarati paragraph.
  Translate every sentence; do not summarize, merge, skip, explain or add
  commentary. Keep the discourse's voice (it is spoken, formal, devotional).
- Keep key terms transliterated rather than replaced, e.g. maya, jiva, Ishwar,
  Brahma, Aksharbrahma, Purushottam, satsang, murti, sadhu, haribhakta, dharma,
  gnan, vairagya, bhakti, atma, moksha, antahkaran, indriyas. In Hindi use the
  Devanagari form (माया, जीव, सत्संग, मूर्ति …).
- `speaker`: who is speaking the paragraph's main content. Paragraph 0 (and any
  purely descriptive paragraph) is the narrator. If someone asks and Shriji
  Maharaj answers within one paragraph, use the asker with type `question` when
  the question is the substance, otherwise Shriji Maharaj with `answer`.
- `type`: `narrative` (scene/description), `question`, or `answer`.
- **Quoted verses:** indices listed in the source's `verseIndices` are Sanskrit
  (occasionally Gujarati/Hindi) verses quoted by the speaker. Give them the same
  speaker and type as the paragraph that introduces them. `en`: a faithful prose
  translation of the verse's meaning in single quotes, e.g. ‘Those devoted to Me…’.
  `hi`: a faithful Hindi prose translation (not a transliteration of the Sanskrit).
- Canonical speaker names (use exactly; transliterate others consistently):

| gu | en | hi |
|---|---|---|
| વર્ણનકાર | Narrator | कथावाचक |
| શ્રીજીમહારાજ | Shriji Maharaj | श्रीजी महाराज |
| મુક્તાનંદ સ્વામી | Muktanand Swami | मुक्तानंद स्वामी |
| ગોપાળાનંદ સ્વામી | Gopalanand Swami | गोपालानंद स्वामी |
| નિત્યાનંદ સ્વામી | Nityanand Swami | नित्यानंद स्वामी |
| બ્રહ્માનંદ સ્વામી | Brahmanand Swami | ब्रह्मानंद स्वामी |
| શુકાનંદ સ્વામી | Shukanand Swami | शुकानंद स्वामी |

**title** — translate the Gujarati `title` (short, e.g. "Continuous Remembrance of God").

**date** — the Vikram Samvat date from paragraph 0, e.g. gu "સંવત ૧૮૭૬, માગશર સુદિ ૪",
en "Samvat 1876, Magshar Sud 4", hi "संवत १८७६, मार्गशीर्ष सुदी ४". Do **not** add a
Gregorian date. Use "" if the text gives no date.

**summary** — 2–3 sentences on what is taught, in each language (write gu natively,
not as a translation of en). **keyTeaching** — one sentence, the central lesson.

**quiz** — exactly 4 questions: 2 `true_false` (`easy`, options exactly as above,
`correctAnswer` 0 = true, 1 = false; make at least one of them false) and 2 `mcq`
(`medium`, 4 options per language in the same order, one correct). Every question
must be answerable from this Vachanamrut alone. The explanation cites what the text says.

Scripts: `gu` fields in Gujarati script, `hi` in Devanagari, `en` in English.
No Markdown inside strings.

## Check your work

Run `npx tsx scripts/ai/validate_ai.ts <from> <to>` from `vachanamrut/` (Node 20:
`PATH=~/.nvm/versions/node/v20.18.0/bin:$PATH`). Fix every error it reports.
