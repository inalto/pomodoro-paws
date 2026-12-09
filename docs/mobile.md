# Build per Android e iOS

L'app desktop e quella mobile sono lo stesso progetto Tauri 2 (`src-tauri/`): stessa logica
Rust, stesso database SQLite, stessa interfaccia.

> **Stato: predisposto, non verificato.** Queste build **non sono state provate** sulla
> macchina di sviluppo (Windows 11, senza Android SDK e senza Mac). Su Windows sono stati
> verificati test, build e avvio dell'app desktop; i passi qui sotto seguono la
> documentazione ufficiale di Tauri 2 (<https://v2.tauri.app/start/prerequisites/>) ma la
> prima build su un dispositivo vero va considerata un collaudo, non una formalità.
> In fondo c'è l'elenco di cosa controllare.
>
> L'unica verifica fatta sul codice mobile è un **controllo dei tipi per Android**: l'host,
> compresa la parte compilata solo su mobile (le notifiche programmate), supera
> `cargo check` e `cargo clippy -- -D warnings` per il target `aarch64-linux-android`.
> Non è una build: senza NDK il C di SQLite non viene compilato, niente viene collegato e
> nessun APK è stato prodotto o avviato. Per iOS non è stato fatto nemmeno questo.

## Cosa è già pronto nel codice

- `src-tauri/Cargo.toml`: la libreria `pomodoro_kitty_lib` è compilata anche come
  `staticlib` (iOS) e `cdylib` (Android).
- `src-tauri/src/lib.rs`: `run()` è marcata `#[cfg_attr(mobile, tauri::mobile_entry_point)]`.
- SQLite è compilato dai sorgenti (`rusqlite` con `bundled`): nessuna libreria di sistema.
- `vite.config.ts` usa `TAURI_DEV_HOST`, necessario per il dev server su un dispositivo.
- Icone per Android e iOS già generate in `src-tauri/icons/android` e `src-tauri/icons/ios`.
- I permessi delle finestre (`src-tauri/capabilities/`) valgono anche su mobile; quello
  della mini finestra è limitato a Linux, macOS e Windows.
- `src-tauri/src/host.rs`: la notifica di fine fase viene **programmata nel sistema** per
  l'ora di fine appena la fase parte (vedi sotto), perché un telefono sospende l'app in
  background.
- Il link al repository nella pagina Info si apre nel browser del sistema tramite il plugin
  `opener` (l'unico indirizzo consentito è quello in `src-tauri/capabilities/main.json`).

## Cosa cambia su mobile

| Desktop | Android / iOS |
| --- | --- |
| Mini finestra sempre in primo piano | Non esiste: il sistema non permette a un'app normale di restare sopra le altre. I comandi `mini_show` / `mini_hide` rispondono con un errore e l'interfaccia non mostra il pulsante. |
| Notifica di sistema a fine fase, mostrata dall'app nel momento in cui chiude la fase | Notifica **programmata nel sistema** per l'ora di fine: arriva anche con lo schermo spento o con l'app sospesa, ed è il modo per sapere che la fase è finita quando l'app non è in primo piano. Il permesso viene chiesto quando attivi le notifiche nelle Impostazioni. |
| Una sola copia dell'app per volta (un secondo avvio porta in primo piano la finestra già aperta) | Ci pensa il sistema: un'app ha un solo processo. |
| Esporta / importa con le finestre di dialogo del sistema | Uguale, con il selettore di documenti del sistema. I percorsi restituiti (`content://…` su Android, `file://…` su iOS) sono aperti dal lato Rust tramite il plugin `fs`. |
| Database in `%APPDATA%`, `~/.local/share`, `~/Library/Application Support` | Database nella cartella privata dell'app (sandbox). Disinstallando l'app si perde: esporta prima lo storico. |
| Finestra 420×760 ridimensionabile | Schermo intero; l'interfaccia è mobile-first. |

### La notifica di fine fase

Quando il telefono sospende l'app in background, si ferma anche il thread che chiude la fase
allo scadere del tempo: una notifica mostrata dall'app arriverebbe solo alla riapertura. Per
questo su Android e iOS la notifica non la mostra l'app ma **il sistema**:

- a ogni chiamata l'host calcola l'avviso della fase in corso (`PhaseEndAlert` in
  `src-tauri/src/host.rs`): ora di fine e testo ("Focus completato. Tempo di pausa!",
  "Focus completato. Tempo di una pausa lunga!", "Pausa finita. Si riparte?"). Il testo
  nomina la fase che il core proporrà e non dice mai che "è iniziata", nemmeno con l'avvio
  automatico attivo: è scritto prima, e a mostrarlo è il sistema, magari con l'app sospesa.
  L'avviso esiste solo se le notifiche sono attive nelle Impostazioni e c'è una fase in corso;
- quando l'avviso cambia, l'host lo programma con il plugin delle notifiche
  (`Schedule::At`, `allow_while_idle`) e ritira quello precedente: **Start** e **Riprendi**
  programmano; **Pausa**, **Reset**, **Salta** e lo spegnimento delle notifiche annullano;
- un avviso la cui ora è già arrivata non viene mai annullato: è del sistema, che lo ha
  mostrato o lo sta mostrando (su Android annullarlo lo toglierebbe anche dallo schermo);
- su mobile l'app **non** mostra una seconda notifica quando chiude la fase: la fonte è una
  sola, quindi l'avviso arriva una volta sola, con l'app in primo piano, in background o
  sospesa;
- alla prima chiamata dopo l'avvio l'host annulla tutto ciò che un'esecuzione precedente
  aveva lasciato in sospeso e riprogramma l'avviso della fase ancora in corso, se c'è.

Lo storico resta corretto in ogni caso: alla prima occasione la fase viene chiusa con l'ora
in cui *doveva* finire, non con quella del risveglio.

**Limiti noti** (non verificabili sulla macchina di sviluppo: vanno provati su un dispositivo).

- **Fasi a catena.** Con "avvia da sole le pause / il focus" la notifica della fase
  *successiva* viene programmata quando l'app chiude quella corrente. Se l'app resta
  sospesa, arriva l'avviso della fase in corso e poi basta, finché non la riapri. Alla
  riapertura la fase successiva parte da sola solo se sono passati al massimo due minuti
  dalla fine (regola del core, `AUTO_START_GRACE_MS`); oltre, viene soltanto proposta.
- **Android, puntualità.** L'ora è arrotondata al secondo successivo. Da Android 12 gli
  allarmi esatti richiedono un permesso che il plugin non dichiara: senza, il sistema può
  consegnare l'avviso con qualche minuto di ritardo quando il telefono è in risparmio
  energetico (Doze). Per averlo puntuale aggiungi a
  `src-tauri/gen/android/app/src/main/AndroidManifest.xml`, dopo `tauri android init`,
  `<uses-permission android:name="android.permission.USE_EXACT_ALARM" />` (Android 13+,
  ammesso da Google Play per timer e sveglie) oppure `SCHEDULE_EXACT_ALARM`.
- **iOS, fuso orario.** Il lato iOS del plugin (versione 2.8.1, `ios/Sources/Notification.swift`)
  legge la data con un formattatore senza fuso orario, cioè come ora locale. L'host gli passa
  quindi l'ora locale del telefono (`as_the_ios_plugin_reads_it` in `host.rs`). È una
  correzione fatta leggendo il codice del plugin, **non provata**: se sul dispositivo la
  notifica arriva sfasata di tante ore quante quelle del tuo fuso, il plugin è cambiato e
  quella funzione va tolta. Una fase a cavallo del cambio d'ora legale può sbagliare di un'ora.
- **Suono.** A fine fase con l'app sospesa si sente il suono di notifica del sistema, non
  il "miao" dell'app (i suoni dell'app sono Web Audio e hanno bisogno della pagina attiva).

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
2. Un ciclo completo con durate da 1 minuto e le notifiche attive: la fase si chiude e la
   notifica arriva **una volta sola e all'ora giusta** in tutti e tre i casi: app in primo
   piano, app in background, schermo spento da almeno un minuto. Su iOS controlla in
   particolare l'ora (vedi "iOS, fuso orario" sopra).
3. Con una fase in corso: **Pausa**, **Reset** e **Salta** non lasciano arrivare la notifica
   della vecchia ora di fine; chiudere l'app dal gestore delle app e riaprirla prima della
   fine la lascia arrivare lo stesso.
4. Pagina Info: il link al repository apre il browser del sistema.
5. Esporta e poi importa lo storico con il selettore del sistema (su Android il file è un
   `content://`).
6. Il pulsante della mini finestra non compare.
7. I suoni partono dopo il primo tocco (regola dei browser mobili sull'audio).
8. Le aree sicure (tacca, barra di navigazione) non coprono i comandi.
