# The wiki sources / I sorgenti della wiki

**English** · [Italiano](#italiano)

This folder holds the pages of the GitHub wiki of `inalto/pomodoro-paws`, written as Markdown and
kept in the main repository so they are reviewed with the code. It is **not** published
automatically: someone with write access copies it into the wiki repository.

## What is here

- `Home.md` (English) and `Home-it.md` (Italian); `_Sidebar.md` and `_Footer.md`, bilingual.
- One page in English and one in Italian for each topic, flat file names:

| English | Italiano |
| --- | --- |
| `Getting-Started` | `Primi-passi` |
| `The-Timer` | `Il-timer` |
| `Goals-and-Tasks` | `Obiettivi-e-task` |
| `History-and-Statistics` | `Storico-e-statistiche` |
| `Characters-and-Backgrounds` | `Personaggi-e-sfondi` |
| `Creating-Characters` | `Creare-personaggi` |
| `Mini-Window` | `Mini-finestra` |
| `Sounds` | `Suoni` |
| `Backup-Import-Export` | `Backup-importa-esporta` |
| `Privacy` | `Privacy-it` |
| `Install-and-Build` | `Installazione-e-build` |
| `Troubleshooting-and-FAQ` | `Problemi-e-FAQ` |
| `Contributing` | `Contribuire` |

- `images/`: the screenshots, in WebP, referenced relatively (`images/name.webp`).

Every page starts with a language switch line. Pages link to each other as `[text](Page-Name)`,
without extension, which is how a GitHub wiki resolves them.

Two file names would differ only by letter case if they followed the obvious pattern
(`Backup-Import-Export` and `Backup-import-export`). Windows and macOS treat those as the same file
(and a wiki should not rely on letter case to tell pages apart), so the Italian page is called
`Backup-importa-esporta`. Keep this in mind when adding pages: Italian and English names must differ
by more than case.

## Publishing

1. In the repository on GitHub, open *Settings → Features* and make sure **Wikis** is on. The wiki
   repository does not exist until the first page has been saved once from the web interface:
   open the *Wiki* tab and create a first page (any text), then continue.
2. Clone the wiki repository, copy the pages and push:

```bash
git clone https://github.com/inalto/pomodoro-paws.wiki.git
cd pomodoro-paws.wiki
# copy everything except this README, which is for the main repository
cp ../pomodoro-paws/wiki/*.md .
rm -f README.md
cp -r ../pomodoro-paws/wiki/images .
git add -A
git commit -m "Update the wiki"
git push
```

3. Open the wiki and check the sidebar, a few links between the two languages, and that the images
   show.

To update, repeat from the clone step (or `git pull` first). If a page is removed from `wiki/`,
remove it from the wiki repository too: copying never deletes.

## Things to check before publishing

- **The pages describe version 0.1.0.** They are checked against the code at the commit they were
  written for. If the app changes, change the pages with it.
- **Screenshots show the Italian interface with invented demo data** (a made-up history), not a
  real person's history.
- **The wiki says the web version is at `https://inalto.github.io/pomodoro-paws/app/`.** That is
  true only once the repository is public, GitHub Pages is set to *GitHub Actions*, and the Pages
  workflow has run.
- **It says the first release has not been published.** When it is, update *Install and build*
  (and the Italian page) and the *Troubleshooting* pages if the installers' behaviour differs.
- **Some links point to files on the `main` branch** (`docs/guide/…`, `docs/character-format*.md`,
  `docs/releasing*.md`, `docs/mobile.md`). They work once those files are committed and the
  repository is public.
- **Links to the community collection** (`https://github.com/inalto/pomodoro-paws-characters`, on
  several pages, in the app, the site, the README and the character guides) work only once that
  repository is published too (its content is prepared locally in `characters-repo/`).

---

## Italiano

Questa cartella contiene le pagine della wiki GitHub di `inalto/pomodoro-paws`, scritte in Markdown e
tenute nel repository principale, così si rivedono insieme al codice. **Non** viene pubblicata in
automatico: la copia nel repository della wiki chi ha i permessi di scrittura.

### Cosa c'è

- `Home.md` (inglese) e `Home-it.md` (italiano); `_Sidebar.md` e `_Footer.md`, bilingue.
- Una pagina in inglese e una in italiano per ogni argomento, con nomi di file piatti (la tabella
  qui sopra le mette in corrispondenza).
- `images/`: le schermate, in WebP, richiamate con percorso relativo (`images/nome.webp`).

Ogni pagina comincia con una riga per cambiare lingua. Le pagine si richiamano con
`[testo](Nome-pagina)`, senza estensione: è così che una wiki GitHub le risolve.

Due nomi di file avrebbero differito solo per le maiuscole se avessimo seguito lo schema ovvio
(`Backup-Import-Export` e `Backup-import-export`). Windows e macOS li trattano come lo stesso file
(e una wiki non dovrebbe affidarsi alle maiuscole per distinguere le pagine), perciò la pagina italiana si
chiama `Backup-importa-esporta`. Quando aggiungi pagine, i nomi italiano e inglese devono differire
per più delle maiuscole.

### Pubblicare

1. Su GitHub, in *Settings → Features*, controlla che **Wikis** sia attivo. Il repository della wiki
   non esiste finché non hai salvato una prima pagina dall'interfaccia web: apri la scheda *Wiki*,
   crea una prima pagina (qualsiasi testo) e poi prosegui.
2. Clona il repository della wiki, copia le pagine e fai il push, con i comandi del riquadro qui
   sopra (`git clone https://github.com/inalto/pomodoro-paws.wiki.git`, copia dei `.md` tranne questo
   README, copia di `images/`, `git add -A`, `git commit`, `git push`).
3. Apri la wiki e controlla la barra laterale, qualche collegamento tra le due lingue e che le
   immagini si vedano.

Per aggiornare si ripete dal clone (o prima `git pull`). Se una pagina viene tolta da `wiki/`, vai a
toglierla anche dal repository della wiki: la copia non cancella mai.

### Da controllare prima di pubblicare

- **Le pagine descrivono la versione 0.1.0**, controllate con il codice al commit per cui sono state
  scritte. Se l'app cambia, si cambiano anche le pagine.
- **Le schermate mostrano l'interfaccia in italiano con dati di prova inventati** (uno storico
  fittizio), non lo storico di una persona vera.
- **La wiki dice che la versione web sta su `https://inalto.github.io/pomodoro-paws/app/`.** È vero
  solo quando il repository è pubblico, GitHub Pages è impostato su *GitHub Actions* e il workflow
  Pages è stato eseguito.
- **Dice che la prima release non è stata pubblicata.** Quando lo sarà, aggiorna *Installazione e
  build* (e la pagina inglese) e le pagine sui problemi se il comportamento degli installer cambia.
- **Alcuni collegamenti puntano a file del ramo `main`** (`docs/guide/…`, `docs/character-format*.md`,
  `docs/releasing*.md`, `docs/mobile.md`). Funzionano quando quei file sono nel repository e il
  repository è pubblico.
- **I collegamenti alla raccolta della comunità** (`https://github.com/inalto/pomodoro-paws-characters`,
  in diverse pagine, nell'app, nel sito, nel README e nelle guide ai personaggi) funzionano solo
  quando anche quel repository è pubblicato (il suo contenuto è preparato in locale in
  `characters-repo/`).
