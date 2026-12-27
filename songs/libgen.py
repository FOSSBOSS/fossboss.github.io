#!/usr/bin/env python3
"""libgen: build the song list for SketchyScore.

Links every .svg in this script's folder from index.html and readme.md.
Add songs, then run:  python3 libgen.py

Both pages are rewritten from scratch each time, so change the text here,
not in the pages.
"""
import html
import re
from pathlib import Path
from urllib.parse import quote

SITE = 'https://fossboss.github.io/'
FOLDER = Path(__file__).resolve().parent


def link(song, options=''):
    return f'{SITE}?{quote(f"{FOLDER.name}/{song}", safe="")}{options}'


def title(song):
    return re.sub(r'[-_\s]+', ' ', Path(song).stem).strip().capitalize()


def find_songs():
    """Only .svg files count, so index.html, readme.md and this script are ignored."""
    songs = []
    for f in FOLDER.iterdir():
        if not f.is_file() or f.suffix.lower() != '.svg' or f.name.startswith('.'):
            continue
        if re.search(r'[\\:?#\x00-\x1f]', f.name):
            print(f'skipped {f.name!r}: the player rejects \\ : ? # in file names')
            continue
        songs.append(f.name)
    return sorted(songs, key=str.lower)


def examples(song):
    path = f'{FOLDER.name}/{song}'
    return [
        ('Load a song', link(song)),
        ('Load it and play it', link(song, '&play')),
        ('Set the loop length, 1 to 32 seconds', link(song, '&loop=16')),
        ('Both together', link(song, '&play&loop=16')),
        ('Long form, same result', f'{SITE}?song={quote(path)}&play&loop=16'),
    ]


NOTES = [
    'Start with ? and put & between options.',
    '%2F is an encoded slash. A plain / works too.',
    'Write a space in a file name as %20.',
    'Browsers may block sound until you tap. If so, a "Click to play" button appears.',
    'Without loop, the song uses the length saved in its file.',
    'The song must be an .svg file on this site.',
]


def make_readme(songs):
    def text(s):
        return re.sub(r'([\\`*_\[\]<>])', r'\\\1', s)

    out = [f'[← Back to SketchyScore]({SITE})', '']
    out += ['# SketchyScore songs', '']
    out += [f'- [{text(title(s))}]({link(s)})' for s in songs]
    if songs:
        out += ['', '## Link syntax', '']
        for what, url in examples(songs[0]):
            out += [f'{what}:', '', '```', url, '```', '']
        out += [f'- {n}' for n in NOTES]
    return '\n'.join(out) + '\n'


def make_index(songs):
    e = html.escape
    items = '\n'.join(f'    <li><a href="{e(link(s))}">{e(title(s))}</a></li>' for s in songs)
    syntax = ''
    if songs:
        rows = '\n'.join(f'  <p>{e(what)}:<br><a href="{e(url)}"><code>{e(url)}</code></a></p>'
                         for what, url in examples(songs[0]))
        notes = '\n'.join(f'    <li>{e(n)}</li>' for n in NOTES)
        syntax = f'  <h2>Link syntax</h2>\n{rows}\n  <ul>\n{notes}\n  </ul>\n'
    return f'''<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>SketchyScore songs</title>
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
  <h1>SketchyScore songs</h1>
  <p><a href="{SITE}">Open a blank score</a></p>
  <ul class="songs">
{items}
  </ul>
{syntax}</body>
</html>
'''


def main():
    songs = find_songs()
    (FOLDER / 'index.html').write_text(make_index(songs), encoding='utf-8')
    (FOLDER / 'readme.md').write_text(make_readme(songs), encoding='utf-8')
    print(f'Linked {len(songs)} songs in index.html and readme.md')


if __name__ == '__main__':
    main()
