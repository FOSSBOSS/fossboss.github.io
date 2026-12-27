[← Back to SketchyScore](https://fossboss.github.io/)

# SketchyScore drawings

- [Eggman](https://fossboss.github.io/?svg%2Feggman.svg)
- [Rouge](https://fossboss.github.io/?svg%2FRouge.svg)
- [Sonic](https://fossboss.github.io/?svg%2Fsonic.svg)

## Link syntax

Load a drawing:

```
https://fossboss.github.io/?svg%2Feggman.svg
```

Load it and play it:

```
https://fossboss.github.io/?svg%2Feggman.svg&play
```

Set the loop length, 1 to 32 seconds:

```
https://fossboss.github.io/?svg%2Feggman.svg&loop=16
```

Both together:

```
https://fossboss.github.io/?svg%2Feggman.svg&play&loop=16
```

Long form, same result:

```
https://fossboss.github.io/?song=svg/eggman.svg&play&loop=16
```

- Start with ? and put & between options.
- %2F is an encoded slash. A plain / works too.
- Write a space in a file name as %20.
- Browsers may block sound until you tap. If so, a "Click to play" button appears.
- Without loop, the drawing uses the length saved in its file.
- The drawing must be an .svg file on this site.
