[English](Install-and-Build) · **Italiano**

# Installazione e build

> **Stato al momento della scrittura (versione 0.1.0).** La prima release non è ancora stata
> pubblicata, quindi non ci sono installer da scaricare. I workflow che li costruiscono non sono mai
> stati eseguiti su GitHub. Finché la prima release non esiste, le strade sono la versione web e la
> compilazione dal sorgente.

## Dove funziona

| Piattaforma | Stato |
| --- | --- |
| **Web** | Funziona ora: niente da installare. Lo storico sta nel `localStorage` del browser, circa 5 MB. |
| **Windows** | Provata dall'autore: test, build e avvio dell'app per computer sono stati eseguiti su Windows 11. Gli installer sono previsti (`.exe` e `.msi`). |
| **macOS** | Stesso codice, non ancora provata. Installer previsto (`.dmg`, Apple Silicon e Intel). |
| **Linux** | Stesso codice, non ancora provata su un desktop. Pacchetti previsti (`.AppImage`, `.deb`, `.rpm`). |
| **Android** | APK di debug costruito su Windows e provato in un emulatore Android 16; non provata su telefoni veri né come build di release firmata. È previsto un `.apk` sperimentale. |
| **iOS** | Predisposta e documentata, non verificata. Si può costruire solo dal sorgente, su un Mac, con un account sviluppatore Apple. |

Non ci sono schede negli store (né Microsoft Store, né Mac App Store, né Google Play, né App Store).

## La versione web

Aprila in un browser: è pubblicata sotto `/app/` sul sito GitHub Pages del progetto,
`https://inalto.github.io/pomodoro-paws/app/`. È un sito statico, quindi puoi anche ospitarla tu:
costruiscila (vedi sotto) e servi la cartella `dist/`.

Il tuo storico resta in quel browser, su quel dispositivo. Se il browser cancella i dati dei siti lo
storico sparisce; esportalo ogni tanto (vedi [Backup, import ed export](Backup-importa-esporta)).

## Gli installer

Quando la prima release sarà pubblicata, gli installer saranno nella pagina *Releases* del
progetto: <https://github.com/inalto/pomodoro-paws/releases>. Una release nasce come bozza e viene
pubblicata a mano dopo aver provato almeno un installer.

Per ora gli installer **non sono firmati**, quindi ogni sistema mostra un avviso la prima volta.
In [Problemi e FAQ](Problemi-e-FAQ) c'è cosa fare su ciascuno.

Su Windows l'installer `.exe` è uno solo, in italiano e in inglese: all'avvio scegli la lingua, già
impostata su quella del sistema. Installa per il tuo utente, senza diritti di amministratore. Gli
`.msi` sono due, uno per lingua, e installano per tutto il computer.

L'app per computer può aggiornarsi da sola: avvisa quando c'è una versione nuova pubblicata e la
installa solo se lo chiedi tu, mai durante una sessione (**Impostazioni → Aggiornamenti**; vedi
[Privacy](Privacy-it)). Finché non esiste una release pubblicata il controllo non trova nulla.

## Compilare dal sorgente

Servono [Rust](https://rustup.rs) (stabile), Node.js 20 o successivo, e i
[prerequisiti di Tauri](https://v2.tauri.app/start/prerequisites/) per il tuo sistema. Su Linux il
workflow di CI installa questi pacchetti (nomi Debian e Ubuntu):
`libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev
libayatana-appindicator3-dev librsvg2-dev`.

```bash
git clone https://github.com/inalto/pomodoro-paws.git
cd pomodoro-paws
rustup target add wasm32-unknown-unknown
npm install
```

| Cosa | Comando |
| --- | --- |
| App per computer in sviluppo | `npm run tauri dev` |
| App per computer, pacchetto installabile | `npm run tauri build` |
| Versione web in sviluppo (<http://localhost:1420>) | `npm run dev` |
| Versione web statica in `dist/` | `npm run build` |
| Android e iOS | vedi [docs/mobile.md](https://github.com/inalto/pomodoro-paws/blob/main/docs/mobile.md) |

`npm run build` compila anche il core Rust in WebAssembly, che serve alla versione web e ai test.
Perché il comando `git clone` qui sopra funzioni per altri, il repository deve essere pubblico.

### Test

```bash
npm run build          # compila anche il core in WebAssembly (serve ai test)
npm test               # unit test (Vitest)
npx playwright install chromium && npm run test:e2e   # end-to-end e accessibilità
cargo test --workspace # core, binding wasm, store SQLite
```

### Dove l'app per computer tiene i dati

Nella cartella dati dell'app del tuo sistema, nel file `pomodoro-paws.sqlite3`. Per un'installazione
portatile, o per far girare una copia accanto a quella installata, imposta la variabile d'ambiente
`POMODORO_PAWS_DATA_DIR` su un'altra cartella prima di avviarla: l'app userà quella cartella, e due
copie su cartelle diverse possono girare insieme.

## Fare una release (per chi mantiene il progetto)

Una release si fa con `npm run release:version -- X.Y.Z`, un commit, un tag `vX.Y.Z` e un push; il
workflow Release costruisce gli installer e crea una bozza. I passi, i segreti di firma facoltativi
e i passi manuali per iOS sono in
[docs/releasing.md](https://github.com/inalto/pomodoro-paws/blob/main/docs/releasing.md).
