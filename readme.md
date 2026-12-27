[← Back to SketchyScore](https://fossboss.github.io/)

# SketchyScore songs

- [Carol of the bells](https://fossboss.github.io/?songs%2Fcarol-of-the-bells.svg)
- [Deck the halls](https://fossboss.github.io/?songs%2Fdeck-the-halls.svg)
- [Happy birthday](https://fossboss.github.io/?songs%2Fhappy_birthday.svg)
- [Jingle bells runaway sleigh](https://fossboss.github.io/?songs%2Fjingle-bells-runaway-sleigh.svg)
- [Jingle bells](https://fossboss.github.io/?songs%2Fjingle-bells.svg)
- [Most wonderful time 32s](https://fossboss.github.io/?songs%2Fmost_wonderful_time_32s.svg)
- [Power pop riff](https://fossboss.github.io/?songs%2Fpower-pop-riff.svg)
- [Russian dance](https://fossboss.github.io/?songs%2Frussian-dance.svg)
- [Surf rock riff](https://fossboss.github.io/?songs%2Fsurf-rock-riff.svg)

## Link syntax

Load a song:

```
https://fossboss.github.io/?songs%2Fcarol-of-the-bells.svg
```

Load it and play it:

```
https://fossboss.github.io/?songs%2Fcarol-of-the-bells.svg&play
```

Set the loop length, 1 to 32 seconds:

```
https://fossboss.github.io/?songs%2Fcarol-of-the-bells.svg&loop=16
```

Both together:

```
https://fossboss.github.io/?songs%2Fcarol-of-the-bells.svg&play&loop=16
```

Long form, same result:

```
https://fossboss.github.io/?song=songs/carol-of-the-bells.svg&play&loop=16
```

- Start with ? and put & between options.
- %2F is an encoded slash. A plain / works too.
- Write a space in a file name as %20.
- Browsers may block sound until you tap. If so, a "Click to play" button appears.
- Without loop, the song uses the length saved in its file.
- The song must be an .svg file on this site.
