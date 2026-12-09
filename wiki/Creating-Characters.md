**English** · [Italiano](Creare-personaggi)

# Creating characters

A character is a drawing and a small description of it. You can add characters made by other
people, export the ones you have, and draw your own. This page is the short version; the full
documents are linked at the end.

## What a character is

A character is two files:

- `character.svg`: a plain SVG drawing, 200 × 200 units, in which some elements carry `data-pk-*`
  attributes that say what they are (a colour you can change, an eye, a pupil, a shape that can be
  switched on or off, a prop that shows in a given state);
- `manifest.json`: the name, the kind (animal or plant), the author, the licence, and the colours
  and shapes the user may change.

There is no code in a character. The app reads the attributes and does the rest: it applies the
colours and shapes, makes the eyes follow the pointer and blink, and changes pose with the timer.
Any SVG that follows the format is coloured, customised and animated automatically. The format is
called PKC.

## Adding a character

1. Open **Personalizza**, and in the **Personaggio** card press **Aggiungi personaggio** (add
   character).
2. Choose either one `.pkc.json` file, or `character.svg` and `manifest.json` together.
3. The app checks the files and shows a preview with the name, the kind (**Tipo**), the author
   (**Autore**), the licence (**Licenza**) and the identifier (**Identificativo**).
4. Press **Aggiungi** (add), or **Sostituisci** (replace) if you had already added a character with
   the same identifier.

![The dialog that asks for confirmation before adding a hedgehog](images/character-import.webp)

The new character appears in a group called **Aggiunti** (added), can be customised like the
others, and is listed with its author and licence on the **Info** page. To remove it use the **×**
on its card.

The file is treated as untrusted. It must pass all the rules of the format: only drawing
elements, no scripts, no external references, and no more than 2000 drawn elements. What is saved
is the cleaned drawing, never the file as it arrived. If something is wrong the app says
**Questo personaggio non può essere aggiunto** (this character cannot be added) with the reasons
(in English) and saves nothing.

Limits:

- the SVG is at most 60 KB, and a `.pkc.json` at most 80 KB;
- you can add at most 24 characters; to add another you remove one first;
- the identifier must not be that of a character bundled with the app: to add a variant of one,
  give it a new identifier in the manifest.

## Exporting a character

On **Personalizza**, **Esporta personaggio** (export character) saves the chosen character, bundled
or added, as `<id>.pkc.json`. You choose between **Originale** (as it was drawn) and **Con le mie
personalizzazioni** (with your customisations), where the colours and shapes you chose become the
defaults. The author and the licence always stay those of the original. A copy of a bundled
character gets a new identifier (for example `cat-mio`), so it can be added next to the original.

## Where to find characters, and where to put yours

The project keeps a repository of community characters, free to use and checked one by one:
<https://github.com/inalto/pomodoro-paws-characters>. To contribute one, see
[Contributing](Contributing). The repository asks that a character be your own original work,
published under **CC BY 4.0** with your name as the author.

## Learn more

- Guide, from a blank canvas to a finished character (Inkscape and Figma included):
  [Creating characters](https://github.com/inalto/pomodoro-paws/blob/main/docs/guide/creating-characters.en.md)
  (in Italian: [Creare un personaggio](https://github.com/inalto/pomodoro-paws/blob/main/docs/guide/creare-personaggi.it.md)).
- The full specification, with the validation rules:
  [PKC v1](https://github.com/inalto/pomodoro-paws/blob/main/docs/character-format.en.md)
  (in Italian: [PKC v1](https://github.com/inalto/pomodoro-paws/blob/main/docs/character-format.md)).
