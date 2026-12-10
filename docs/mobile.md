# Build per Android e iOS

L'app desktop e quella mobile sono lo stesso progetto Tauri 2 (`src-tauri/`): stessa logica
Rust, stesso database SQLite, stessa interfaccia.

## Stato

| Piattaforma | Stato |
| --- | --- |
| **Android** | **APK di debug costruito e provato in un emulatore** (Windows 11, dicembre 2026; dettagli sotto). Non provati: telefoni veri, build di release firmata, AAB, Play Store. |
| **iOS** | **Build di debug per il simulatore costruita e provata nel simulatore** (Mac Apple Silicon, macOS 27.2.1, Xcode 27.2, iOS 27.2, dicembre 2026; dettagli sotto). Non provati: iPhone veri, firma, IPA, TestFlight, App Store. |
| **macOS** | **Solo costruita**: `.app` di debug arm64, non firmata (firma ad hoc del linker), sullo stesso Mac. **Non avviata davvero**: il Mac era raggiungibile solo via SSH, con la sessione grafica di un altro utente (sotto). Non provati: finestre, mini finestra, notifiche, aggiornamenti, firma e notarizzazione, i pacchetti costruiti da GitHub Actions. |

### Android: cosa è stato verificato

Su Windows 11 con JDK Temurin 17.0.21.1, Android SDK a riga di comando (senza Android Studio),
NDK 28.2.13676358, Rust 1.100.0, Tauri CLI 2.13.0:

- `npx tauri android init` ha generato `src-tauri/gen/android` (Gradle 9.9.2, Android Gradle
  Plugin 9.5.2, Kotlin 2.2.10, `compileSdk`/`targetSdk` 37, `minSdk` 24). Il progetto è ora
  **nel repository** (sotto, "Il progetto Android").
- `npx tauri android build --debug --apk` ha compilato i quattro ABI (arm64-v8a, armeabi-v7a,
  x86, x86_64) senza errori e prodotto un APK universale di debug di 615 MB
  (`app-universal-debug.apk`; la libreria Rust di debug con i simboli pesa 140–160 MB per ABI;
  con `CARGO_PROFILE_DEV_DEBUG=0` quella x86_64 scende da 159 a 30 MB e l'APK solo x86_64 pesa
  38 MB, provato anche questo nell'emulatore).
  Gradle ha scaricato da sé la piattaforma `android-37.0` e i build-tools 36.0.0. La prima
  build completa ha richiesto più di 20 minuti (download di Gradle e dipendenze compresi).
- **Senza `init`**: tolti i file del progetto Android che il repository esclude (come in un
  clone nuovo), `npx tauri android build --debug --apk --target x86_64` li ha ricreati e ha
  prodotto un APK funzionante. È il percorso del workflow di release.
- `aapt2 dump badging`: pacchetto `com.inalto.pomodoropaws`, `versionName` 0.1.0 e
  `versionCode` 1000 (dalla versione 0.1.0, `major*1000000 + minor*1000 + patch`), etichetta
  "Pomodoro Paws", icona di avvio dell'app, permessi `POST_NOTIFICATIONS`,
  `USE_EXACT_ALARM`, `SCHEDULE_EXACT_ALARM` (solo fino ad Android 12L), `RECEIVE_BOOT_COMPLETED`.
- **Emulatore**: Android 16 (API 36, immagine `google_apis` x86_64, revisione 7, WebView 133),
  profilo Pixel 4, emulatore 37.3.10 con accelerazione WHPX, navigazione a gesti. Provato:
  - avvio a freddo in 0,8–1,9 s; Timer fermo e in corso, Storico, Statistiche, Personalizza,
    Impostazioni; tema scuro del sistema; navigazione a tre pulsanti;
  - **barre di sistema**: né la barra di stato né la barra dei gesti (o dei pulsanti)
    coprono l'intestazione o la navigazione in basso, e la tastiera non copre il campo del task
    (vedi "Bordo a bordo" sotto);
  - **indietro** (gesto dal bordo e tasto): torna alla pagina precedente; dalla prima pagina
    manda l'app in background senza chiuderla;
  - **notifiche**: attivandole in Impostazioni compare la richiesta di permesso di Android 13+;
    con il focus a 1 minuto la notifica di fine fase arriva **all'ora prevista, al secondo**,
    con l'app in background, a schermo spento e in **Doze forzato**
    (`dumpsys deviceidle force-idle`); `dumpsys alarm` mostra un allarme esatto
    (`window=0`, `exactAllowReason=policy_permission`). **Pausa** toglie l'allarme, **Riprendi**
    lo rimette all'ora nuova;
  - **dati**: dopo `am force-stop` e un nuovo avvio ritornano obiettivo, pomodori del giorno,
    task, durate e notifiche attive (database in `/data/data/com.inalto.pomodoropaws/`);
  - **logcat** senza crash (nessun `FATAL`, panic o `FORTIFY`) nelle prove finali.
- `cargo clippy -p pomodoro-paws --target x86_64-linux-android -- -D warnings` senza avvisi
  (con `CC_x86_64_linux_android` e `AR_x86_64_linux_android` che puntano al clang e a
  `llvm-ar` dell'NDK), e nessun avviso Rust nella build Android.
- Desktop ancora a posto dopo le modifiche: `cargo test -p pomodoro-paws` (66 test),
  `cargo clippy -p pomodoro-paws --all-targets -- -D warnings`, `cargo build -p pomodoro-paws`,
  `cargo fmt --all -- --check`.

**Non verificato**: telefoni veri (produttori con risparmio energetico aggressivo, schermi con
tacca), la build di release (minificazione R8 attiva nel `build.gradle.kts` generato) e la sua
firma, l'AAB, la pubblicazione su Google Play, il job Android del workflow di release (mai
eseguito su GitHub), esporta/importa con il selettore di documenti, il link della pagina Info.

### iOS: cosa è stato verificato

Su un Mac Apple Silicon con macOS 27.2.1, Xcode 27.2 (SDK iOS 27.2), Rust 1.99.1 con i target
iOS, Node 26.15, Tauri CLI 2.13.0, xcodegen 2.46.0, CocoaPods 1.17.0; sorgenti copiati dal
commit `33485f8` (`git archive`), senza certificati di firma installati:

- `npx tauri ios init --ci` ha generato `src-tauri/gen/apple` (progetto Xcode creato con
  xcodegen, iOS minimo 15.0). Il progetto è ora **nel repository** (sotto, "Il progetto Xcode").
  Avvisa che non ci sono certificati di firma: per il simulatore non servono.
- `npx tauri ios build --debug --target aarch64-sim --ci` ha compilato senza errori e senza
  avvisi Rust (l'unico avviso è quello di wasm-bindgen sul core web, uguale su ogni
  piattaforma) e prodotto `src-tauri/gen/apple/build/arm64-sim/Pomodoro Paws.app` (96 MB;
  `com.inalto.pomodoropaws`, versione 0.1.0, iOS minimo 15.0, firma ad hoc). Prima build
  completa: circa 3 minuti, `npm ci` escluso. Nessuna modifica al codice Rust è servita.
- **Senza `init`**: in una copia nuova dei sorgenti con solo i file del progetto Xcode che il
  repository tiene (come in un clone), `npm ci` e la stessa `tauri ios build` hanno prodotto
  l'app senza errori, e la build non ha modificato nessuno dei file tenuti nel repository.
- `cargo test -p pomodoro-paws` sul Mac: 74 test passati. Clippy non era installato sul Mac.
- **Simulatore**: iPhone 18 Pro (iOS 27.2, con Dynamic Island), lingua italiana, fuso orario
  dell'Europa centrale (UTC+1). App installata con `xcrun simctl install` e guidata da un piccolo
  test di interfaccia XCUITest scritto per la prova (fuori dal repository: tocca i pulsanti
  per etichetta, legge i testi e salva le schermate). Provato:
  - avvio: la finestra dell'obiettivo del giorno, poi Timer fermo, Impostazioni, Timer in
    corso, Storico, Personalizza (schermate guardate una per una);
  - **conto alla rovescia**: con il focus a 1 minuto il timer passa da 00:59 a 00:55 in 4
    secondi;
  - **aree sicure**: l'intestazione delle pagine comincia sotto la barra di stato (titolo a
    74 pt dall'alto su 874; la Dynamic Island sta dentro la barra di stato, e le schermate di
    `simctl` non la disegnano) e la barra di navigazione in basso finisce a 834 pt, sopra
    l'indicatore home, con lo sfondo della barra che arriva fino al bordo. Scorrendo una pagina
    lunga (Impostazioni) il contenuto passa però **sotto** la barra di stato trasparente:
    nessun comando resta coperto, ma testo della pagina e ora di sistema si sovrappongono. Da
    allora una copertura fissa, nel colore dello sfondo della pagina, sta sopra l'area in alto
    (vedi la nota più avanti sulla copertura), verificata solo con i test del browser e non
    ancora nel simulatore;
  - **notifiche**: attivandole in Impostazioni compare la richiesta di permesso di iOS
    (accettata); con il focus a 1 minuto e l'app in background, la notifica "Focus completato.
    Tempo di pausa!" è comparsa **61,5 secondi dopo Start**, cioè all'ora giusta, con il
    simulatore in un fuso diverso da UTC (vedi "iOS, fuso orario" sotto). Riaprendo l'app la
    fase era chiusa e proposta la pausa breve;
  - **dati**: chiusa l'app (`terminate`) a fase in corso e riaperta, il timer continuava dal
    punto giusto (00:23 a 37 secondi dall'inizio); chiusa e riaperta di nuovo dopo la fine della
    fase, restavano il pomodoro nello Storico (1 di 8, 1 min), il focus a 1 minuto e le
    notifiche attive;
  - log dell'app (`simctl spawn … log show`) senza panic né crash.

**Non verificato su iOS**: iPhone veri (la Dynamic Island vera, tastiera, risparmio energetico),
la firma con un team Apple, l'IPA, TestFlight e App Store, la notifica con il telefono bloccato
da ore, esporta/importa con il selettore di documenti, il link della pagina Info, i suoni, il
tema scuro, l'iPad.

### macOS: cosa è stato verificato

Sullo stesso Mac e dalla stessa copia dei sorgenti:

- `npm ci` e `npx tauri build --debug --bundles app` hanno compilato l'app (arm64) e prodotto
  `target/debug/bundle/macos/Pomodoro Paws.app` (56 MB), ma il comando è poi **fallito** sul
  pacchetto di aggiornamento: con `createUpdaterArtifacts` attivo la CLI vuole la chiave privata
  (`TAURI_SIGNING_PRIVATE_KEY`), che sul Mac non c'è. La build locale è stata quindi rifatta con
  `--config '{"bundle":{"createUpdaterArtifacts":false}}'` (solo per quella build; il file di
  configurazione non cambia), finita senza errori.
- Il pacchetto: `Info.plist` con `com.inalto.pomodoropaws`, versione 0.1.0, categoria
  Produttività, macOS minimo 10.13, icona `icon.icns`; eseguibile Mach-O arm64 con la sola firma
  ad hoc del linker (`codesign --verify` risponde "code has no resources but signature indicates
  they must be present", cioè il pacchetto non è sigillato da una firma).
- **Avvio: non verificabile.** Al Mac si accedeva solo via SSH, e la sessione grafica (console)
  era di un altro utente. Lanciato l'eseguibile con `POMODORO_PAWS_DATA_DIR` su una cartella
  vuota, il processo resta vivo ma AppKit non finisce mai l'avvio (`sample` lo mostra fermo in
  `-[NSApplication run]` in attesa di eventi): nessuna finestra, nessun database creato, nessun
  panic nel log. `open` rifiuta l'avvio (`OSLaunchdErrorDomain` 125: nessuna sessione grafica per
  quell'utente). Restano quindi da provare con un utente collegato al Mac: finestra principale,
  database, blocco della cartella dati e seconda copia rifiutata, mini finestra e trasparenza,
  notifiche, controllo degli aggiornamenti.

## Cosa è già pronto nel codice

- `src-tauri/Cargo.toml`: la libreria `pomodoro_paws_lib` è compilata anche come
  `staticlib` (iOS) e `cdylib` (Android).
- `src-tauri/src/lib.rs`: `run()` è marcata `#[cfg_attr(mobile, tauri::mobile_entry_point)]`.
- SQLite è compilato dai sorgenti (`rusqlite` con `bundled`): nessuna libreria di sistema.
- `vite.config.ts` usa `TAURI_DEV_HOST`, necessario per il dev server su un dispositivo.
- Icone per Android e iOS già generate in `src-tauri/icons/android` e `src-tauri/icons/ios`;
  quelle Android sono anche copiate nel progetto (`src-tauri/gen/android/app/src/main/res`),
  quelle iOS nel progetto Xcode (sotto, "Il progetto Xcode").
- I permessi delle finestre (`src-tauri/capabilities/`) valgono anche su mobile; quelli
  della mini finestra e degli aggiornamenti (`mini.json`, `updates.json`) sono limitati a
  Linux, macOS e Windows.
- `src-tauri/src/host.rs`: la notifica di fine fase viene **programmata nel sistema** per
  l'ora di fine appena la fase parte (vedi sotto), perché un telefono sospende l'app in
  background.
- Il link al repository nella pagina Info si apre nel browser del sistema tramite il plugin
  `opener` (gli indirizzi consentiti sono solo i quattro elencati in
  `src-tauri/capabilities/main.json`: repository, raccolta dei personaggi, guida per crearli,
  pagina dell'ultima release).

### Il progetto Android (`src-tauri/gen/android`)

Generato da `tauri android init` e tenuto nel repository, come consiglia Tauri. Le modifiche
fatte a mano dopo la generazione:

- `app/src/main/AndroidManifest.xml`: `USE_EXACT_ALARM` e `SCHEDULE_EXACT_ALARM`
  (`maxSdkVersion` 32), per la notifica puntuale (sotto).
- `app/src/main/java/com/inalto/pomodoropaws/MainActivity.kt`: margini delle barre di
  sistema, colore delle barre, tasto indietro (sotto, "Bordo a bordo" e "Indietro").
- `app/src/main/res`: icone di avvio dell'app al posto di quelle di esempio, e
  `drawable/ic_stat_paws.xml`, la faccia del gatto a un colore per la barra di stato.
- `.gitignore`: oltre a quanto genera Tauri (cartelle `build`, `.gradle`,
  `local.properties`, `key.properties`, `keystore.properties`, i file che `tauri android
  build` rigenera), esclude `*.jks` e `*.keystore`.

Il resto lo riscrive `tauri android build` a ogni build (`app/tauri.properties` con la
versione, `app/src/main/assets/tauri.conf.json`, il codice Kotlin in `generated/`, le librerie
`.so` in `jniLibs/`): è escluso dal repository. **Non rilanciare `tauri android init`**: si
perderebbero le modifiche qui sopra. Se un aggiornamento di Tauri lo richiede, rigenera in una
copia e confronta.

### Il progetto Xcode (`src-tauri/gen/apple`)

Generato da `tauri ios init` (Tauri CLI 2.13.0) e tenuto nel repository come quello Android:
`project.yml` (la descrizione da cui xcodegen crea il progetto), `pomodoro-paws.xcodeproj`,
`pomodoro-paws_iOS/Info.plist` ed entitlements (vuoti), `Sources/` (il `main.mm` che chiama la
libreria Rust), `Assets.xcassets`, `LaunchScreen.storyboard`, `ExportOptions.plist` (metodo
`debugging`), un `Podfile` senza pod. Le modifiche fatte a mano dopo la generazione:

- `Assets.xcassets/AppIcon.appiconset`: le icone di `src-tauri/icons/ios` (stessi nomi di file)
  al posto di quelle di esempio di Tauri, **senza canale alfa**, che App Store Connect rifiuta.
  Al commit `33485f8` i PNG di `src-tauri/icons/ios` avevano un canale alfa (quasi opaco: alfa
  minimo 254 nell'icona da 1024): le copie nel progetto sono quelle immagini appoggiate sullo
  sfondo crema `#fbf3e6` (il colore di `--ios-color`) e salvate senza alfa (`sips -g hasAlpha`
  risponde `no`). Quando le icone dell'app cambiano, vanno ricopiate qui, senza alfa.
- `.gitignore`: oltre a quanto genera Tauri (`xcuserdata/`, `build/`, `Externals/`), esclude
  `.tauri` e `assets` (riscritti a ogni build), `Pods/`, `.DS_Store` e il materiale di firma
  (`*.p12`, profili di provisioning, `AuthKey_*.p8`).

`tauri ios build` riscrive a ogni build `Info.plist` (la versione viene da `tauri.conf.json`) e
il progetto Xcode; nella prova il contenuto è rimasto identico. Le librerie Rust finiscono in
`Externals/`, l'app in `build/`, entrambe escluse. **Non rilanciare `tauri ios init`**: rimette
le icone di esempio. Dopo un `tauri icon` controlla l'alfa delle icone del progetto
(`sips -g hasAlpha …`). Non lanciare mai `npx tauri icon` senza `-o` che punti a una cartella
temporanea: sovrascrive le icone ritoccate a mano; le icone si generano da `design/` con
`design/tools` (vedi `design/README.md`). Se un aggiornamento di Tauri richiede di rigenerare il progetto, fallo in
una copia e confronta.

### Bordo a bordo

L'app disegna sotto la barra di stato e sotto la barra dei gesti (Android 15+ lo impone, e
l'attività generata chiama `enableEdgeToEdge()`), ma la WebView di Android riporta
`env(safe-area-inset-*)` uguale a 0 (provato con WebView 133): i margini CSS dell'interfaccia
non servono, e senza correzione l'intestazione finiva sotto la barra di stato e la
navigazione in basso a filo della barra dei gesti (sotto i pulsanti, con la navigazione a tre
pulsanti). `MainActivity` quindi:

- mette la pagina dentro le aree libere (barre di sistema, ritaglio della fotocamera e
  tastiera: con la tastiera aperta il campo del task resta visibile);
- colora le due strisce delle barre con lo sfondo della pagina: l'interfaccia tiene
  `<meta name="theme-color">` uguale al suo sfondo (`src/composables/useTheme.ts`), uno script
  aggiunto all'avvio di ogni pagina ne segnala i cambi, e le icone delle barre diventano chiare
  o scure di conseguenza (tema chiaro, scuro, colore della fase).

Una WebView che un giorno riportasse i margini veri non dovrebbe cambiare nulla: la pagina non
è più sotto le barre, quindi i margini che vede restano zero (ragionamento, non provato).

### Indietro

Il tasto o il gesto indietro torna alla pagina precedente dell'app (lo gestisce Tauri). Dalla
prima pagina l'app va in background invece di chiudersi, come fa Android 12+ con la prima
schermata delle app: chiudendosi terminava anche il processo, e durante quella chiusura libc
scriveva nel log "FORTIFY: pthread_mutex_lock called on a destroyed mutex" (uscita comunque
con codice 0, senza tombstone).

## Cosa cambia su mobile

| Desktop | Android / iOS |
| --- | --- |
| Mini finestra sempre in primo piano | Non esiste: il sistema non permette a un'app normale di restare sopra le altre. I comandi `mini_show` / `mini_hide` rispondono con un errore e l'interfaccia non mostra il pulsante. |
| Notifica di sistema a fine fase, mostrata dall'app nel momento in cui chiude la fase | Notifica **programmata nel sistema** per l'ora di fine: arriva anche con lo schermo spento o con l'app sospesa, ed è il modo per sapere che la fase è finita quando l'app non è in primo piano. Il permesso viene chiesto quando attivi le notifiche nelle Impostazioni. |
| Una sola copia dell'app per volta (un secondo avvio porta in primo piano la finestra già aperta) | Ci pensa il sistema: un'app ha un solo processo. |
| Esporta / importa con le finestre di dialogo del sistema | Uguale, con il selettore di documenti del sistema. I percorsi restituiti (`content://…` su Android, `file://…` su iOS) sono aperti dal lato Rust tramite il plugin `fs`. |
| Database in `%APPDATA%`, `~/.local/share`, `~/Library/Application Support` | Database nella cartella privata dell'app (sandbox). Disinstallando l'app si perde: esporta prima lo storico. |
| Finestra 420×760 ridimensionabile | Schermo intero; l'interfaccia è mobile-first. |
| Aggiornamenti: controllo su GitHub e installazione dall'app (`src-tauri/src/updates.rs`) | Nessun controllo e nessuna richiesta di rete: il plugin `updater` non è registrato e l'interfaccia non mostra l'avviso. L'app si aggiorna dallo store o installando a mano un APK più recente. |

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
- alla prima chiamata dopo l'avvio l'host annulla l'ultimo avviso che un'esecuzione
  precedente aveva programmato, se la sua ora non è ancora arrivata, e riprogramma quello
  della fase ancora in corso, se c'è;
- su Android la notifica ha l'icona del gatto nella barra di stato e mostra il testo anche
  espansa (`icon`, `icon_color` e `large_body` in `host.rs`: il plugin 2.8.1 non accetta una
  configurazione `plugins.notification`, con la quale l'app non parte nemmeno).

Lo storico resta corretto in ogni caso: alla prima occasione la fase viene chiusa con l'ora
in cui *doveva* finire, non con quella del risveglio.

**Limiti noti.**

- **Fasi a catena.** Con "avvia da sole le pause / il focus" la notifica della fase
  *successiva* viene programmata quando l'app chiude quella corrente. Se l'app resta
  sospesa, arriva l'avviso della fase in corso e poi basta, finché non la riapri. Alla
  riapertura la fase successiva parte da sola solo se sono passati al massimo due minuti
  dalla fine (regola del core, `AUTO_START_GRACE_MS`); oltre, viene soltanto proposta.
  Non provato nell'emulatore.
- **Android, puntualità.** L'ora è arrotondata al secondo successivo. Il progetto dichiara
  `USE_EXACT_ALARM` (Android 13+, concesso all'installazione) e `SCHEDULE_EXACT_ALARM` fino ad
  Android 12L: nell'emulatore l'allarme risulta esatto e la notifica è arrivata puntuale anche
  in Doze. Su Google Play `USE_EXACT_ALARM` è ammesso solo per app la cui funzione principale
  è una sveglia, un timer o un calendario: un timer Pomodoro dovrebbe rientrarci, ma la
  dichiarazione va fatta nella Play Console. Se Google la rifiutasse, togli `USE_EXACT_ALARM`
  e alza `maxSdkVersion` di `SCHEDULE_EXACT_ALARM` (che però l'utente può revocare): senza
  allarmi esatti il plugin ripiega su un allarme inesatto, che in Doze può arrivare con
  minuti di ritardo.
- **iOS, fuso orario.** Il lato iOS del plugin (versione 2.8.1, `ios/Sources/Notification.swift`)
  legge la data con un formattatore senza fuso orario, cioè come ora locale. L'host gli passa
  quindi l'ora locale del telefono (`as_the_ios_plugin_reads_it` in `host.rs`). Nel simulatore
  (iOS 27.2, fuso UTC+1) la notifica di un focus da 1 minuto è arrivata 61,5 secondi dopo Start:
  la correzione funziona (senza, l'ora letta dal plugin sarebbe stata un'ora prima, cioè già
  passata). Su un iPhone vero non è
  provata: se la notifica arriva sfasata di tante ore quante quelle del tuo fuso, il plugin è
  cambiato e quella funzione va tolta. Una fase a cavallo del cambio d'ora legale può
  sbagliare di un'ora.
- **Suono.** A fine fase con l'app sospesa si sente il suono di notifica del sistema, non
  il "miao" dell'app (i suoni dell'app sono Web Audio e hanno bisogno della pagina attiva).
  Nell'emulatore, con l'app in background ma non ancora sospesa, logcat mostra che l'app ha
  avviato anche il suo suono, e che Android 16 tende a silenziare l'audio delle app in
  background.

## Android

### Prerequisiti (una volta)

Servono un JDK 17, l'Android SDK con NDK e i target Rust. Android Studio è comodo ma non
necessario: la build verificata usava solo gli strumenti a riga di comando.

1. **JDK 17**: quello di Android Studio (`jbr`) oppure un JDK 17 qualsiasi (verificato:
   Temurin 17.0.21.1).
2. **Android SDK**: dallo *SDK Manager* di Android Studio, oppure con `sdkmanager` dei
   *Command-line Tools*:

   ```sh
   sdkmanager "platform-tools" "platforms;android-37.0" "build-tools;36.0.0" "ndk;28.2.13676358"
   ```

   Sono le versioni della build verificata. Piattaforma e build-tools mancanti Gradle li
   scarica da sé, se le licenze sono state accettate (`sdkmanager --licenses`).
3. Variabili d'ambiente.

   Windows (PowerShell, poi riapri il terminale):

   ```powershell
   [System.Environment]::SetEnvironmentVariable("JAVA_HOME", "C:\Program Files\Android\Android Studio\jbr", "User")   # o la cartella del tuo JDK 17
   [System.Environment]::SetEnvironmentVariable("ANDROID_HOME", "$env:LocalAppData\Android\Sdk", "User")
   [System.Environment]::SetEnvironmentVariable("NDK_HOME", "$env:LocalAppData\Android\Sdk\ndk\28.2.13676358", "User")
   ```

   Linux / macOS (nel profilo della shell):

   ```sh
   export JAVA_HOME=/opt/android-studio/jbr                 # macOS: "/Applications/Android Studio.app/Contents/jbr/Contents/Home"
   export ANDROID_HOME="$HOME/Android/Sdk"                  # macOS: "$HOME/Library/Android/sdk"
   export NDK_HOME="$ANDROID_HOME/ndk/28.2.13676358"
   ```

4. Target Rust:

   ```sh
   rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
   ```

### Comandi

Dalla radice del progetto, dopo `npm install`. Il progetto Android esiste già: niente
`tauri android init`.

```sh
npx tauri android build --debug --apk                   # APK universale di debug (i quattro ABI)
npx tauri android build --debug --apk --target x86_64   # solo x86_64: molto più veloce, per l'emulatore
npx tauri android dev                                    # emulatore o dispositivo collegato, con ricarica a caldo
npx tauri android build --apk --aab                      # release (da firmare, sotto)
```

L'APK di debug finisce in
`src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk`; l'AAB di
release in `…/outputs/bundle/universalRelease/`. Tauri produce un pacchetto universale;
`--split-per-abi` ne fa uno per ABI, utile solo fuori da Google Play. La versione viene da
`src-tauri/tauri.conf.json` (`version`), scritta da Tauri in `app/tauri.properties` a ogni build.

Per un APK di debug senza i simboli di debug della libreria Rust (circa 30 MB per ABI invece
di 150) imposta `CARGO_PROFILE_DEV_DEBUG=0`, come fa il workflow di release.

### Provare in un emulatore

Con l'accelerazione hardware (`emulator -accel-check`: su Windows serve WHPX, cioè la
*Piattaforma hypervisor Windows*):

```sh
sdkmanager "emulator" "system-images;android-36;google_apis;x86_64"
echo no | avdmanager create avd -n pk_api36 -k "system-images;android-36;google_apis;x86_64" -d pixel_4
emulator -avd pk_api36 -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -port 5584 &
adb -s emulator-5584 wait-for-device
adb -s emulator-5584 install -r src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk
adb -s emulator-5584 shell am start -n com.inalto.pomodoropaws/.MainActivity
adb -s emulator-5584 exec-out screencap -p > schermata.png
adb -s emulator-5584 emu kill
```

Comandi utili per le prove: `adb shell dumpsys alarm` (l'allarme della notifica),
`adb shell dumpsys deviceidle force-idle` / `unforce` (Doze), `adb shell am force-stop
com.inalto.pomodoropaws`, `adb shell cmd uimode night yes|no` (tema scuro), `adb logcat`.
Nelle build di debug la pagina si ispeziona da `chrome://inspect` (WebView debuggabile).

### Firma (per installare o pubblicare una release)

Non provata.

1. Crea un keystore (non metterlo nel repository: `*.jks` e `*.keystore` sono esclusi):

   ```sh
   keytool -genkey -v -keystore ~/upload-keystore.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
   ```

2. Crea `src-tauri/gen/android/keystore.properties` (escluso dal repository) con
   `password=…`, `keyAlias=upload`, `storeFile=/percorso/assoluto/upload-keystore.jks`.
3. In `src-tauri/gen/android/app/build.gradle.kts` aggiungi il blocco `signingConfigs` che
   legge quel file e assegnalo al build type `release`, come descritto in
   <https://v2.tauri.app/distribute/sign/android/>.

Il workflow di release fa invece la firma fuori da Gradle (`apksigner`, `jarsigner`) con il
keystore nei segreti: vedi [releasing.md](releasing.md).

### Note

- Versione minima: Android 7 (API 24), il default di Tauri; `targetSdk` 37.
- Su Android 13 e successivi le notifiche richiedono il consenso dell'utente: lo chiede
  l'app quando attivi "Notifiche" nelle Impostazioni (verificato nell'emulatore).
- Gradle mostra alcuni avvisi di deprecazione (opzioni in `gradle.properties` che Tauri
  imposta per compatibilità con Gradle 9, API Kotlin deprecate nel codice di Tauri): non
  bloccano la build.

## iOS

Serve un **Mac** con **Xcode** completo (non bastano i Command Line Tools). Verificato nel
simulatore (sopra, "iOS: cosa è stato verificato"); i comandi per un iPhone vero e per la
pubblicazione seguono la documentazione di Tauri e non sono provati.

### Prerequisiti (una volta)

```sh
rustup target add aarch64-apple-ios x86_64-apple-ios aarch64-apple-ios-sim
brew install cocoapods xcodegen
```

La build verificata usava xcodegen 2.46.0 e CocoaPods 1.17.0 (il progetto non usa pod).

Per provare su un dispositivo vero e per pubblicare serve un team di sviluppo Apple:
impostalo con la variabile `APPLE_DEVELOPMENT_TEAM` oppure in `src-tauri/tauri.conf.json`
sotto `bundle > iOS > developmentTeam`. Senza, `tauri ios` avvisa che non trova certificati,
ma la build per il simulatore funziona lo stesso.

### Comandi

Dalla radice del progetto, dopo `npm ci`. Il progetto Xcode esiste già: niente `tauri ios init`.

```sh
npx tauri ios build --debug --target aarch64-sim --ci   # simulatore su Mac Apple Silicon (verificato)
npx tauri ios dev                # avvia sul simulatore o su un dispositivo collegato (non provato)
npx tauri ios dev --open --host  # oppure apre Xcode (con --host per un dispositivo vero; non provato)
npx tauri ios build              # IPA di release, da firmare (non provato; `--export-method` per App Store / TestFlight)
```

L'app per il simulatore finisce in
`src-tauri/gen/apple/build/arm64-sim/Pomodoro Paws.app`. Per provarla (nella prova sono
stati usati `install`, `terminate`, `uninstall` e `shutdown`, con l'identificativo del
simulatore al posto di `booted`; avvio, tocchi e schermate li ha fatti il test XCUITest):

```sh
xcrun simctl boot "iPhone 18 Pro"
xcrun simctl install booted "src-tauri/gen/apple/build/arm64-sim/Pomodoro Paws.app"
xcrun simctl launch booted com.inalto.pomodoropaws
xcrun simctl io booted screenshot schermata.png
xcrun simctl terminate booted com.inalto.pomodoropaws
xcrun simctl shutdown booted
```

Il log dell'app: `xcrun simctl spawn booted log show --last 10m --predicate 'process ==
"Pomodoro Paws"'`. Le schermate di `simctl` non disegnano la Dynamic Island.

Su un dispositivo vero, al primo avvio in sviluppo iOS chiede il permesso di accedere alla
rete locale: va concesso, altrimenti l'app non raggiunge il dev server.

### Note

- Versione minima: iOS 15, il default di Tauri 2.13.
- Le icone iOS non possono essere trasparenti né avere un canale alfa: vedi "Il progetto Xcode"
  sopra.
- Le aree sicure (Dynamic Island, indicatore home) passano dalla CSS `env(safe-area-inset-*)`
  dell'interfaccia, che la WebView di iOS riporta: verificato nel simulatore (iPhone 18 Pro).
  Scorrendo, il contenuto passa sotto la barra di stato, che è trasparente. Per questo l'app
  ora mette una copertura fissa, nel colore dello sfondo della pagina, sopra l'area sicura in alto
  (alta quanto `env(safe-area-inset-top)`, quindi 0 px su Android e dove non c'è area sicura): il
  contenuto che scorre passa dietro la copertura invece di sovrapporsi all'ora di sistema, e le
  anteprime fisse di Personalizza cominciano sotto l'area sicura. Provata solo con i test del
  browser (Chromium, area sicura simulata); **non ancora ricontrollata nel simulatore iOS**.

## macOS

Stesso Mac, app desktop (`tauri build`). Solo la build è verificata (sopra, "macOS: cosa è
stato verificato").

```sh
npm ci
npx tauri build --debug --bundles app                                            # serve TAURI_SIGNING_PRIVATE_KEY (pacchetto di aggiornamento)
npx tauri build --debug --bundles app --config '{"bundle":{"createUpdaterArtifacts":false}}'   # prova locale senza la chiave (verificato)
```

Il pacchetto finisce in `target/debug/bundle/macos/Pomodoro Paws.app`. Per provarlo serve un
utente collegato al Mac (non basta SSH): per esempio
`POMODORO_PAWS_DATA_DIR=/tmp/pp "target/debug/bundle/macos/Pomodoro Paws.app/Contents/MacOS/pomodoro-paws"`
con una cartella dati separata. Firma e notarizzazione per la distribuzione: vedi
[releasing.md](releasing.md) (non provate).

## Da controllare alla prima build su un dispositivo

Fra parentesi cosa è già stato visto nell'emulatore Android e nel simulatore iOS.

1. L'app si avvia e il database viene creato (Impostazioni → cambia una durata, chiudi e
   riapri). *(Android: sì, anche dopo un arresto forzato. iOS simulatore: sì, dopo
   `terminate`.)*
2. Un ciclo completo con durate da 1 minuto e le notifiche attive: la fase si chiude e la
   notifica arriva **una volta sola e all'ora giusta** in tutti e tre i casi: app in primo
   piano, app in background, schermo spento da almeno un minuto. Su iOS controlla in
   particolare l'ora (vedi "iOS, fuso orario" sopra). *(Android: in background, a schermo
   spento e in Doze forzato, all'ora giusta. iOS simulatore: in background, all'ora giusta;
   schermo spento non provato.)*
3. Con una fase in corso: **Pausa**, **Reset** e **Salta** non lasciano arrivare la notifica
   della vecchia ora di fine; chiudere l'app dal gestore delle app e riaprirla prima della
   fine la lascia arrivare lo stesso. *(Android: Pausa toglie l'allarme e Riprendi lo
   rimette; il resto non provato.)*
4. Pagina Info: il link al repository apre il browser del sistema.
5. Esporta e poi importa lo storico con il selettore del sistema (su Android il file è un
   `content://`).
6. Il pulsante della mini finestra non compare. *(iOS simulatore: i pulsanti della pagina
   Timer sono solo Start/Pausa, Reset, Salta e l'obiettivo.)*
7. I suoni partono dopo il primo tocco (regola dei browser mobili sull'audio).
8. Le aree sicure (tacca, barra di navigazione) non coprono i comandi. *(Android: sì con la
   barra dei gesti e con i tre pulsanti, senza tacca; tastiera compresa. iOS simulatore,
   iPhone 18 Pro: sì; tastiera non provata.)*
9. Su un telefono con risparmio energetico del produttore (Xiaomi, Samsung, Huawei…) la
   notifica arriva anche dopo ore di schermo spento.
