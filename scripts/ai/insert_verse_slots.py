"""Insert empty slots for quoted verses into agent output made before verses were extracted.

Usage: python3 scripts/ai/insert_verse_slots.py
Slots get the introducing paragraph's speaker/type, empty en/hi, and "needsVerse": true.
"""
import json, os
HERE = os.path.dirname(os.path.abspath(__file__))
patched = []
for n in range(1, 274):
    out = os.path.join(HERE, 'out', f'v_{n}.json')
    if not os.path.exists(out):
        continue
    src = json.load(open(os.path.join(HERE, '..', 'extracted', f'gu_{n}.json'), encoding='utf-8'))
    v = json.load(open(out, encoding='utf-8'))
    verses = src['verseIndices']
    if not verses or len(v['paragraphs']) != len(src['paragraphs']) - len(verses):
        continue
    for i in verses:  # ascending, so earlier inserts already shifted later ones into place
        prev = v['paragraphs'][i - 1]
        v['paragraphs'].insert(i, {'speaker': prev['speaker'], 'type': prev['type'], 'en': '', 'hi': '', 'needsVerse': True})
    json.dump(v, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    patched.append(n)
print('patched', len(patched), patched)
