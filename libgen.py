#!/usr/bin/env python3
"""libgen: build the lists of scores for SketchyScore.

Writes index.html and readme.md in each folder named in FOLDERS, linking every
.svg in that folder. Add scores, then run:  python3 libgen.py

Those pages are rewritten from scratch each time, so change the text here, not
in the pages. The index.html and readme.md beside this script are never touched.
"""
import html
import re
from pathlib import Path
from urllib.parse import quote

SITE = 'https://fossboss.github.io/'
ROOT = Path(__file__).resolve().parent
# Each folder to list, and what its pages call one score.
FOLDERS = {'songs': 'song', 'svg': 'drawing'}


def link(folder, song, options=''):
    return f'{SITE}?{quote(f"{folder}/{song}", safe="")}{options}'


def title(song):
    return re.sub(r'[-_\s]+', ' ', Path(song).stem).strip().capitalize()


def find_songs(folder):
    """Only .svg files count, so index.html and readme.md are ignored."""
    songs = []
    for f in (ROOT / folder).iterdir():
        if not f.is_file() or f.suffix.lower() != '.svg' or f.name.startswith('.'):
            continue
        if re.search(r'[\\:?#\x00-\x1f]', f.name):
            print(f'skipped {folder}/{f.name!r}: the player rejects \\ : ? # in file names')
            continue
        songs.append(f.name)
    return sorted(songs, key=str.lower)


def examples(folder, song):
    path = f'{folder}/{song}'
    return [
        (f'Load a {FOLDERS[folder]}', link(folder, song)),
        ('Load it and play it', link(folder, song, '&play')),
        ('Set the loop length, 1 to 32 seconds', link(folder, song, '&loop=16')),
        ('Both together', link(folder, song, '&play&loop=16')),
        ('Long form, same result', f'{SITE}?song={quote(path)}&play&loop=16'),
    ]


def notes(folder):
    return [
        'Start with ? and put & between options.',
        '%2F is an encoded slash. A plain / works too.',
        'Write a space in a file name as %20.',
        'Browsers may block sound until you tap. If so, a "Click to play" button appears.',
        f'Without loop, the {FOLDERS[folder]} uses the length saved in its file.',
        f'The {FOLDERS[folder]} must be an .svg file on this site.',
    ]


def make_readme(folder, songs):
    def text(s):
        return re.sub(r'([\\`*_\[\]<>])', r'\\\1', s)

    out = [f'[← Back to SketchyScore]({SITE})', '']
    out += [f'# SketchyScore {FOLDERS[folder]}s', '']
    out += [f'- [{text(title(s))}]({link(folder, s)})' for s in songs]
    if songs:
        out += ['', '## Link syntax', '']
        for what, url in examples(folder, songs[0]):
            out += [f'{what}:', '', '```', url, '```', '']
        out += [f'- {n}' for n in notes(folder)]
    return '\n'.join(out) + '\n'


def make_index(folder, songs):
    e = html.escape
    heading = f'SketchyScore {FOLDERS[folder]}s'
    items = '\n'.join(f'    <li><a href="{e(link(folder, s))}">{e(title(s))}</a></li>' for s in songs)
    syntax = ''
    if songs:
        rows = '\n'.join(f'  <p>{e(what)}:<br><a href="{e(url)}"><code>{e(url)}</code></a></p>'
                         for what, url in examples(folder, songs[0]))
        tips = '\n'.join(f'    <li>{e(n)}</li>' for n in notes(folder))
        syntax = f'  <h2>Link syntax</h2>\n{rows}\n  <ul>\n{tips}\n  </ul>\n'
    return f'''<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{heading}</title>
  <style>
    body {{ max-width: 760px; margin: 0 auto; padding: 16px; background: #151619; color: #eff0ee; font: 16px/1.5 "DM Sans", system-ui, sans-serif; }}
    h1, h2 {{ font-family: Georgia, serif; font-weight: 500; }}
    h2 {{ margin-top: 36px; }}
    a {{ color: #d3f58b; }}
    code {{ font-size: 14px; overflow-wrap: anywhere; }}
    .songs {{ list-style: none; padding: 0; }}
    .songs a {{ display: block; padding: 11px 13px; margin-bottom: 6px; background: #212327; border: 1px solid #45464b; border-radius: 7px; text-decoration: none; }}
  </style>
</head>
<body>
  <h1>{heading}</h1>
  <p><a href="{SITE}">Open a blank score</a></p>
  <ul class="songs">
{items}
  </ul>
{syntax}</body>
</html>
'''


def main():
    for folder, name in FOLDERS.items():
        if not (ROOT / folder).is_dir():
            print(f'skipped {folder}/: no such folder')
            continue
        songs = find_songs(folder)
        (ROOT / folder / 'index.html').write_text(make_index(folder, songs), encoding='utf-8')
        (ROOT / folder / 'readme.md').write_text(make_readme(folder, songs), encoding='utf-8')
        print(f'{folder}/: linked {len(songs)} {name}s in index.html and readme.md')


if __name__ == '__main__':
    main()
