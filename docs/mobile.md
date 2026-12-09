# Build per Android e iOS

L'app desktop e quella mobile sono lo stesso progetto Tauri 2 (`src-tauri/`): stessa logica
Rust, stesso database SQLite, stessa interfaccia.

> **Stato: predisposto, non verificato.** Queste build **non sono state provate** sulla
> macchina di sviluppo (Windows 11, senza Android SDK e senza Mac). Su Windows sono stati
> verificati test, build e avvio dell'app desktop; i passi qui sotto seguono la
> documentazione ufficiale di Tauri 2 (<https://v2.tauri.app/start/prerequisites/>) ma la
> prima build su un dispositivo vero va considerata un collaudo, non una formalità.
> In fondo c'è l'elenco di cosa controllare.

## Cosa è già pronto nel codice

- `src-tauri/Cargo.toml`: la libreria `pomodoro_kitty_lib` è compilata anche come
  `staticlib` (iOS) e `cdylib` (Android).
- `src-tauri/src/lib.rs`: `run()` è marcata `#[cfg_attr(mobile, tauri::mobile_entry_point)]`.
- SQLite è compilato dai sorgenti (`rusqlite` con `bundled`): nessuna libreria di sistema.
- `vite.config.ts` usa `TAURI_DEV_HOST`, necessario per il dev server su un dispositivo.
- Icone per Android e iOS già generate in `src-tauri/icons/android` e `src-tauri/icons/ios`.
- I permessi delle finestre (`src-tauri/capabilities/`) valgono anche su mobile; quello
  della mini finestra è limitato a Linux, macOS e Windows.

## Cosa cambia su mobile

| Desktop | Android / iOS |
| --- | --- |
| Mini finestra sempre in primo piano | Non esiste: il sistema non permette a un'app normale di restare sopra le altre. I comandi `mini_show` / `mini_hide` rispondono con un errore e l'interfaccia non mostra il pulsante. |
| Notifica di sistema a fine fase | Uguale, ed è il modo per sapere che la fase è finita quando l'app non è in primo piano. Il permesso viene chiesto quando attivi le notifiche nelle Impostazioni. |
| Esporta / importa con le finestre di dialogo del sistema | Uguale, con il selettore di documenti del sistema. I percorsi restituiti (`content://…` su Android, `file://…` su iOS) sono aperti dal lato Rust tramite il plugin `fs`. |
| Database in `%APPDATA%`, `~/.local/share`, `~/Library/Application Support` | Database nella cartella privata dell'app (sandbox). Disinstallando l'app si perde: esporta prima lo storico. |
| Finestra 420×760 ridimensionabile | Schermo intero; l'interfaccia è mobile-first. |

**Limite noto.** Quando il telefono sospende l'app in background, anche il thread che chiude
la fase allo scadere del tempo viene sospeso: la notifica può arrivare in ritardo, o solo
alla riapertura. Lo storico resta corretto in ogni caso: alla prima occasione la fase viene
chiusa con l'ora in cui *doveva* finire, non con quella del risveglio. Per una notifica
puntuale anche ad app sospesa servirebbe programmare una notifica locale del sistema a ogni
Start / Pausa (il plugin la supporta su mobile): non è stato fatto perché non verificabile qui.

## Android

### Prerequisiti (una volta)

1. **Android Studio**, che porta con sé il JDK 17 (`jbr`).
2. Dallo *SDK Manager* di Android Studio installa: Android SDK Platform, Android SDK
   Platform-Tools, NDK (Side by side), Android SDK Build-Tools, Android SDK Command-line Tools.
3. Variabili d'ambiente.

   Windows (PowerShell, poi riapri il terminale):

   ```powershell
   [System.Environment]::SetEnvironmentVariable("JAVA_HOME", "C:\Program Files\Android\Android Studio\jbr", "User")
   [System.Environment]::SetEnvironmentVariable("ANDROID_HOME", "$env:LocalAppData\Android\Sdk", "User")
   $ndk = Get-ChildItem -Name "$env:LocalAppData\Android\Sdk\ndk" | Select-Object -Last 1
   [System.Environment]::SetEnvironmentVariable("NDK_HOME", "$env:LocalAppData\Android\Sdk\ndk\$ndk", "User")
   ```

   Linux / macOS (nel profilo della shell):

   ```sh
   export JAVA_HOME=/opt/android-studio/jbr                 # macOS: "/Applications/Android Studio.app/Contents/jbr/Contents/Home"
   export ANDROID_HOME="$HOME/Android/Sdk"                  # macOS: "$HOME/Library/Android/sdk"
   export NDK_HOME="$ANDROID_HOME/ndk/$(ls -1 $ANDROID_HOME/ndk | tail -1)"
   ```

4. Target Rust:

   ```sh
   rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
   ```

### Comandi

Dalla radice del progetto, dopo `npm install`:

```sh
npx tauri android init          # crea il progetto Android in src-tauri/gen/android (una volta)
npx tauri icon src-tauri/app-icon.svg --ios-color "#fbf3e6"   # copia le icone nel progetto appena creato
npx tauri android dev           # avvia su emulatore o dispositivo collegato, con ricarica a caldo
npx tauri android dev --open    # oppure apre Android Studio
npx tauri android build         # APK e AAB di release
npx tauri android build --apk   # solo APK
```

Gli artefatti finiscono di norma in
`src-tauri/gen/android/app/build/outputs/apk/universal/release/` e
`…/outputs/bundle/universalRelease/`.

### Firma (per installare o pubblicare una release)

1. Crea un keystore (non metterlo nel repository):

   ```sh
   keytool -genkey -v -keystore ~/upload-keystore.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
   ```

2. Crea `src-tauri/gen/android/keystore.properties` con `password=…`, `keyAlias=upload`,
   `storeFile=/percorso/assoluto/upload-keystore.jks`.
3. In `src-tauri/gen/android/app/build.gradle.kts` aggiungi il blocco `signingConfigs` che
   legge quel file e assegnalo al build type `release`, come descritto in
   <https://v2.tauri.app/distribute/sign/android/>.

### Note

- Versione minima: Android 7 (API 24), il default di Tauri.
- Su Android 13 e successivi le notifiche richiedono il consenso dell'utente: lo chiede
  l'app quando attivi "Notifiche" nelle Impostazioni.
- La radice `.gitignore` esclude tutta `src-tauri/gen/`. Se vuoi tenere sotto controllo di
  versione le modifiche al progetto Android (firma, manifest), togli `gen/android` da
  quell'esclusione: Tauri consiglia di versionarlo.

## iOS

Serve un **Mac** con **Xcode** completo (non bastano i Command Line Tools).

### Prerequisiti (una volta)

```sh
rustup target add aarch64-apple-ios x86_64-apple-ios aarch64-apple-ios-sim
brew install cocoapods
```

Per provare su un dispositivo vero e per pubblicare serve un team di sviluppo Apple:
impostalo con la variabile `APPLE_DEVELOPMENT_TEAM` oppure in `src-tauri/tauri.conf.json`
sotto `bundle > iOS > developmentTeam`.

### Comandi

```sh
npx tauri ios init              # crea il progetto Xcode in src-tauri/gen/apple (una volta)
npx tauri icon src-tauri/app-icon.svg --ios-color "#fbf3e6"   # copia le icone nel progetto appena creato
npx tauri ios dev               # avvia sul simulatore o su un dispositivo collegato
npx tauri ios dev --open --host # oppure apre Xcode (con --host per un dispositivo vero)
npx tauri ios build             # IPA di release (vedi `npx tauri ios build --help` per il metodo di esportazione)
```

Su un dispositivo vero, al primo avvio in sviluppo iOS chiede il permesso di accedere alla
rete locale: va concesso, altrimenti l'app non raggiunge il dev server.

### Note

- Versione minima: iOS 15, il default di Tauri 2.13.
- Le icone iOS non possono essere trasparenti: lo sfondo crema `#fbf3e6` è quello passato
  con `--ios-color`.

## Da controllare alla prima build su un dispositivo

Niente di questo è stato provato; è l'elenco di ciò che dipende dalla piattaforma.

1. L'app si avvia e il database viene creato (Impostazioni → cambia una durata, chiudi e riapri).
2. Un ciclo completo con durate da 1 minuto: la fase si chiude e la notifica arriva, con
   l'app in primo piano e in background.
3. Esporta e poi importa lo storico con il selettore del sistema (su Android il file è un
   `content://`).
4. Il pulsante della mini finestra non compare.
5. I suoni partono dopo il primo tocco (regola dei browser mobili sull'audio).
6. Le aree sicure (tacca, barra di navigazione) non coprono i comandi.
