# Rilasciare Pomodoro Paws

English version: [releasing.en.md](releasing.en.md).

> **Stato:** i workflow in `.github/workflows` sono scritti sulla documentazione attuale di
> Tauri e GitHub e controllati con `actionlint` e un parser YAML, ma **non sono mai stati
> eseguiti su GitHub**. Al primo giro aspettati qualche correzione: i punti più probabili sono
> l'AppImage su Linux, il job Android e i passi di firma (vedi "Primo avvio" in fondo).

## Fare una release

1. Controlla che `main` sia verde (workflow **CI**).
2. Imposta la versione ovunque con un solo comando:

   ```bash
   npm run release:version -- 0.2.0
   ```

   Aggiorna `package.json`, `package-lock.json`, la versione del workspace Cargo in
   `Cargo.toml` (pk-core, pk-wasm e l'app la ereditano), le tre voci del workspace in
   `Cargo.lock`, `"version"` in `src-tauri/tauri.conf.json` e `APP_VERSION` in
   `src/config.ts` (la versione che l'app mostra in Info e Impostazioni; un test Rust la
   confronta con Cargo). `npm run release:version -- --print` mostra cosa contiene ogni file,
   `--check 0.2.0` fallisce se qualcosa differisce (lo usa il workflow di release).
   Facoltativo: scrivi le note per l'avviso di aggiornamento in `release-notes/0.2.0.md`
   (testo semplice, sotto).
3. Commit e tag:

   ```bash
   git commit -am "chore: release 0.2.0"
   git tag v0.2.0
   git push origin main v0.2.0
   ```

4. Sul tag parte il workflow **Release**. Per prima cosa controlla che tag e versioni
   coincidano e, se no, si ferma con un messaggio chiaro (correggi, cancella il tag con
   `git tag -d v0.2.0 && git push origin :refs/tags/v0.2.0` e ricrealo).
5. Aspetta la matrice: Windows x64 (NSIS `.exe` e due `.msi`, sotto), macOS arm64 e x64
   (`.dmg`), Linux x64 (`.AppImage`, `.deb`, `.rpm`), i pacchetti di aggiornamento con le loro
   firme `.sig`, poi `latest.json` (scritto una volta sola dal job **Update manifest**, sotto), e il
   job Android sperimentale (`.apk`, `.aab`).
6. In *Releases* trovi una **bozza** "Pomodoro Paws v0.2.0" con le note generate (la crea una volta
   sola il job **Draft release**; i job della matrice caricano i file in quella, per id, così non
   nascono bozze doppie; rilanciando il workflow la bozza viene riusata). Scarica e prova
   almeno un installer, rivedi le note e premi **Publish**. Anche l'avvio manuale (*Actions >
   Release > Run workflow*) crea una bozza, con la versione di `package.json`.
7. **Solo dopo Publish** le app già installate vedono la nuova versione (sotto, "Aggiornamenti
   dall'app").

Impostazioni del repository, una tantum: *Settings > Actions > General > Workflow permissions*
su "Read and write permissions" (serve a creare la bozza) e *Settings > Pages > Source* su
"GitHub Actions" (per il sito).

## Installer per Windows

- **NSIS** (`Pomodoro Paws_0.2.0_x64-setup.exe`): uno solo, in inglese e in italiano. All'avvio
  mostra la scelta della lingua, già impostata sulla lingua del sistema (italiano su un Windows
  italiano; inglese per tutte le altre). Installa per l'utente corrente, senza diritti di
  amministratore (`installMode: currentUser`), e mostra la licenza MIT.
- **MSI**: uno per lingua, `Pomodoro Paws_0.2.0_x64_it-IT.msi` e
  `Pomodoro Paws_0.2.0_x64_en-US.msi`; contengono la stessa app, cambia solo la lingua
  dell'installazione.
- In *Impostazioni > App installate* (o *Programmi e funzionalità*) l'app compare come
  "Pomodoro Paws", editore "Alain Martini", con la versione e il link al repository. Le
  descrizioni, il copyright, la categoria e la licenza vengono da `bundle` in
  `src-tauri/tauri.conf.json`.

## Aggiornamenti dall'app

L'app per computer controlla all'avvio e poi una volta al giorno
`https://github.com/inalto/pomodoro-paws/releases/latest/download/latest.json` (si spegne in
*Impostazioni → Aggiornamenti*). Il percorso di una versione:

1. Il workflow di release costruisce, oltre agli installer, i **pacchetti di aggiornamento**
   (`bundle.createUpdaterArtifacts`: su Windows l'`.exe` NSIS e gli `.msi`, su macOS
   `.app.tar.gz`, su Linux l'`.AppImage`, il `.deb` e l'`.rpm`), ognuno con la sua firma `.sig`.
   La firma usa la chiave privata del segreto `TAURI_SIGNING_PRIVATE_KEY` (sotto). Quando tutti e
   quattro i job desktop sono riusciti, il job **Update manifest** scrive `latest.json` una volta
   sola, dall'elenco finale dei file della bozza (`scripts/updater-json.mjs`): versione, note, data
   e per ogni piattaforma l'indirizzo del pacchetto e la firma. Fallisce, senza scrivere nulla, se
   manca `windows-x86_64`, `darwin-aarch64`, `darwin-x86_64` o `linux-x86_64`, se un pacchetto
   non ha la firma o se una firma non è legata alla versione della release. (I quattro job non lo
   scrivono da soli: riscrivendo a turno lo stesso file, uno potrebbe cancellare in silenzio la
   piattaforma di un altro.) Se un job desktop fallisce non c'è `latest.json`: non pubblicare.
2. Tutto resta nella **bozza**: `…/releases/latest/download/latest.json` indica sempre l'ultima
   release *pubblicata*, e una bozza non lo è. Finché non premi **Publish** nessuna app
   installata vede la nuova versione: è il cancello voluto.
3. Dopo **Publish**, ogni app installata con il controllo attivo la trova al primo avvio o entro
   24 ore. Sulla pagina Timer compare "È disponibile Pomodoro Paws 0.2.0" con **Novità**, **Aggiorna
   ora**, **Più tardi** e **Salta questa versione**; se l'utente ha attivato le notifiche arriva
   anche una notifica (una sola per versione).
4. **Aggiorna ora** scarica il pacchetto, ne verifica la firma con la chiave pubblica scritta
   nell'app (`plugins.updater.pubkey`), lo installa e riavvia l'app. Durante una sessione chiede
   prima e installa a timer fermo. Un pacchetto con una firma sbagliata non viene installato.

Dettagli che contano:

- **Note ("Novità").** Sono il `releaseBody` del workflow, preso da `release-notes/<versione>.md`
  se esiste (altrimenti una riga generica). L'app le mostra come testo semplice: niente Markdown,
  niente HTML. Le note generate da GitHub stanno solo nella pagina della release.
- **Windows.** In `latest.json` la voce generica `windows-x86_64` è l'installer NSIS; chi ha
  installato da MSI riceve l'MSI italiano (`windows-x86_64-msi`: cambia solo la lingua della
  finestrella di avanzamento). L'installazione è `passive`, con una barra di avanzamento e
  nessuna domanda dell'installer. Quella NSIS è per l'utente e non chiede altro; l'MSI installa
  per tutto il computer, quindi quando un'installazione da MSI si aggiorna Windows chiede
  l'autorizzazione da amministratore (UAC).
- **Solo versioni stabili.** L'app ignora le pre-release (`0.3.0-beta.1`) e non propone mai una
  versione più vecchia. Per provare una pre-release, scaricala a mano. Una versione con il
  trattino viene creata anche come **pre-release** di GitHub, così, anche se pubblicata, non
  diventa mai la release "latest" che le app installate leggono.
- **Una release sbagliata già pubblicata** non si ritira dalle app che l'hanno installata:
  pubblica subito una versione successiva con la correzione. Rimettere in bozza la release
  sbagliata ferma chi non l'ha ancora presa (`latest` torna alla precedente, che non è più
  recente di quella installata: nessuna proposta).
- Il primo avvio del workflow con l'aggiornamento è descritto in "Primo avvio" in fondo.

## Chiave di firma degli aggiornamenti

Una coppia di chiavi minisign. La **pubblica** è in `src-tauri/tauri.conf.json`
(`plugins.updater.pubkey`) ed è dentro ogni app installata; la **privata** firma i pacchetti e non
va mai nel repository. Quella in uso è senza password e sta nel computer del manutentore in
`~/.tauri/pomodoro-paws.key`.

**Segreto.** In *Settings > Secrets and variables > Actions* crea `TAURI_SIGNING_PRIVATE_KEY` con
il **contenuto** del file `.key` (una riga base64), e `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` se la
chiave ha una password. Senza `TAURI_SIGNING_PRIVATE_KEY` una build da tag **si ferma subito** con
un errore chiaro: pacchetti di aggiornamento non firmati non vengono mai pubblicati. Un avvio
manuale senza chiave costruisce gli installer ma nessun pacchetto di aggiornamento né
`latest.json`.

**Copia di sicurezza.** Conserva il file `.key` (e la password, se c'è) fuori dal repository, in
due posti: per esempio un gestore di password e un disco cifrato. **Se la chiave si perde, le app
installate non potranno più aggiornarsi da sole**: accettano solo pacchetti firmati con quella
chiave. Gli utenti dovrebbero scaricare a mano un installer nuovo.

**Firmare in locale** (prove): `TAURI_SIGNING_PRIVATE_KEY` accetta anche il percorso del file.

```bash
TAURI_SIGNING_PRIVATE_KEY=~/.tauri/pomodoro-paws.key TAURI_SIGNING_PRIVATE_KEY_PASSWORD= npx tauri build
```

(`tauri build` non legge `TAURI_SIGNING_PRIVATE_KEY_PATH`: provato, la build finisce con "A
public key has been found, but no private key". La legge solo `tauri signer sign`.) L'app
richiede che la firma contenga la versione (`requireSignedVersion`). La build ce la scrive; per
firmare un pacchetto a mano devi indicarla tu:
`npx tauri signer sign --app-version 0.2.0 <file>`. Una firma senza versione, o con una versione
diversa da quella di `latest.json`, viene rifiutata.

**Sostituire la chiave (rotazione).** Cosa rompe: ogni app installata conosce solo la chiave
pubblica con cui è stata costruita. Una release firmata con una chiave nuova viene **rifiutata**
da tutte le copie installate ("firma non valida"), che restano ferme finché l'utente non
reinstalla a mano. Per cambiare chiave senza perdere nessuno:

1. Genera la nuova coppia, questa volta **con una password** (il comando la chiede; non esiste
   un modo di aggiungere una password alla chiave attuale: una chiave con password è una chiave
   nuova):

   ```bash
   npx tauri signer generate -w ~/.tauri/pomodoro-paws-2.key
   ```

2. Pubblica **un'ultima release firmata con la chiave vecchia** che contiene già la **nuova**
   chiave pubblica in `plugins.updater.pubkey` (aggiorna anche il test
   `updates_come_only_from_the_published_releases_and_must_be_signed_by_us` in
   `src-tauri/src/lib.rs`). In pratica: cambia `pubkey` nel repository, ma lascia nei segreti la
   chiave privata vecchia per questa release.
3. Dopo che gli utenti hanno avuto il tempo di aggiornarsi, metti la chiave privata nuova in
   `TAURI_SIGNING_PRIVATE_KEY` e la sua password in `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: dalla
   release successiva si firma con quella. Chi è rimasto a una versione precedente al passo 2
   dovrà reinstallare a mano.

Se la chiave privata è **compromessa** (qualcuno può firmare pacchetti che le app accettano),
fai subito i passi 1–3 e avvisa gli utenti di reinstallare dalla pagina delle release.

## Sito (Pages)

A ogni push su `main` il workflow **Pages** pubblica `site/` (la landing page) alla radice e la
versione browser dell'app sotto `/app/`. Finché `site/` non esiste l'app è pubblicata alla radice.

## Segreti

Si aggiungono in *Settings > Secrets and variables > Actions*. `TAURI_SIGNING_PRIVATE_KEY` è
**obbligatorio** per le build da tag (sopra). Gli altri sono facoltativi: se mancano la build non
fallisce, quella piattaforma esce semplicemente non firmata.

| Segreto | A cosa serve | Dove si ottiene |
| --- | --- | --- |
| `TAURI_SIGNING_PRIVATE_KEY` | firma dei pacchetti di aggiornamento (**obbligatorio** sui tag) | Il contenuto del file della chiave privata (`~/.tauri/pomodoro-paws.key`), sopra |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | idem | La password della chiave; lascialo vuoto (o non crearlo) per la chiave attuale, che non ne ha |
| `WINDOWS_CERTIFICATE` | firma Windows | Certificato di firma codice `.pfx` in base64: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("cert.pfx"))` (PowerShell) |
| `WINDOWS_CERTIFICATE_PASSWORD` | firma Windows | Password scelta all'esportazione del `.pfx` |
| `APPLE_CERTIFICATE` | firma macOS | Certificato "Developer ID Application" esportato da Keychain Access in `.p12`, poi `openssl base64 -A -in cert.p12` |
| `APPLE_CERTIFICATE_PASSWORD` | firma macOS | Password impostata all'esportazione del `.p12` |
| `APPLE_SIGNING_IDENTITY` | firma macOS | Nome del certificato, es. `Developer ID Application: Nome Cognome (TEAMID)` (`security find-identity -v -p codesigning`) |
| `APPLE_ID` | notarizzazione | Email del tuo Apple ID |
| `APPLE_PASSWORD` | notarizzazione | **Password specifica per app**, da account.apple.com > Accesso e sicurezza |
| `APPLE_TEAM_ID` | notarizzazione | Team ID di 10 caratteri, developer.apple.com > Membership |
| `ANDROID_KEYSTORE_BASE64` | firma Android | Il keystore di upload in base64 (sotto) |
| `ANDROID_KEYSTORE_PASSWORD` | firma Android | Password del keystore |
| `ANDROID_KEY_ALIAS` | firma Android | Alias della chiave (`upload` nei comandi sotto) |
| `ANDROID_KEY_PASSWORD` | firma Android | Facoltativa; se manca si usa quella del keystore |

Firma e notarizzazione su macOS richiedono l'Apple Developer Program a pagamento (99 $/anno). I
certificati Windows li vendono le autorità di certificazione; dal 2024 nemmeno gli EV danno
reputazione immediata a SmartScreen. Alternativa per Windows: Azure Artifact Signing (ex Trusted
Signing), configurato come in <https://v2.tauri.app/distribute/sign/windows/> con un
`bundle.windows.signCommand`; il workflow non lo collega ancora.

## Come appaiono le build non firmate

- **Windows:** SmartScreen mostra "Windows ha protetto il PC". Clic su *Ulteriori informazioni*,
  poi *Esegui comunque*. Con Smart App Control attivo (Windows 11) un installer non firmato può
  essere bloccato del tutto. L'MSI mostra "Autore sconosciuto".
- **macOS senza certificato:** il workflow firma "ad hoc" (senza firma Apple Silicon direbbe che
  l'app è "danneggiata"). Al primo avvio Gatekeeper rifiuta: apri *Impostazioni di Sistema >
  Privacy e sicurezza* e premi *Apri comunque* (oppure clic destro sull'app > *Apri*). Una build
  firmata ma non notarizzata si comporta allo stesso modo.
- **Linux:** nessun avviso. Rendi eseguibile l'AppImage (`chmod +x`).
- **Android:** senza keystore la build è un APK *debug*, con "DEBUG-unsigned-for-testing-only"
  nel nome. Il telefono chiede di consentire le app da origini sconosciute. Non può andare su
  Google Play.

## Keystore Android

```bash
keytool -genkey -v -keystore upload-keystore.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
base64 -w0 upload-keystore.jks     # macOS: base64 -i upload-keystore.jks
```

Incolla il base64 in `ANDROID_KEYSTORE_BASE64`, le password e `upload` negli altri segreti.
**Conserva una copia del `.jks` e delle password** fuori dal repository: perderlo significa non
poter più aggiornare la stessa app (Play App Signing può reimpostare una chiave di *upload*, ma
solo tramite Google). Il job firma dopo la build con `zipalign` + `apksigner` (APK) e `jarsigner`
(AAB), invece di modificare `build.gradle.kts`, che il progetto generato sovrascriverebbe.

Il progetto Android (`src-tauri/gen/android`) è nel repository, con le modifiche fatte a mano
(permessi per la notifica puntuale, margini delle barre di sistema, icone: vedi
[mobile.md](mobile.md)), quindi il job **non** esegue `tauri android init`: installa SDK,
piattaforma, build-tools e NDK nelle versioni della build provata in locale, rende eseguibile
`gradlew` (da Windows Git può non registrare il bit) e lancia `tauri android build`. Con il
keystore costruisce APK e AAB di release e li firma; senza, un APK di debug. Lo stesso tipo di
build (APK di debug) è stato costruito e provato in un emulatore su Windows; il job in sé non è
ancora mai girato su GitHub, per questo è `continue-on-error`: non può bloccare una release. Le
app Android non controllano aggiornamenti (li gestisce lo store).

## iOS (manuale, non in CI)

iOS richiede un account Apple Developer a pagamento, quindi la CI non lo costruisce. Su un Mac
con Xcode:

1. `npx tauri ios init` (una volta), poi copia le icone già pronte:
   `cp src-tauri/icons/ios/AppIcon-*.png src-tauri/gen/apple/Assets.xcassets/AppIcon.appiconset/`
   (stessi nomi di file; vengono dal logo in `design/`, vedi la sezione *Rigenerare* di
   [`design/README.md`](../design/README.md)). Non usare `npx tauri icon` senza `-o`: sovrascrive
   le icone proprie di Windows e Android.
2. In `src-tauri/tauri.conf.json` imposta `bundle.iOS.developmentTeam` (oppure la variabile
   `APPLE_DEVELOPMENT_TEAM`) con il tuo Team ID.
3. `npx tauri ios build` produce un `.ipa` (con `--export-method app-store-connect` per lo store).
4. Caricalo su App Store Connect con Transporter oppure `xcrun altool --upload-app --type ios -f
   percorso/app.ipa --apiKey KEY_ID --apiIssuer ISSUER_ID`.
5. In App Store Connect apri *TestFlight*, aggiungi i tester interni e rispondi alla domanda
   sulla conformità all'esportazione (l'app non usa crittografia oltre a quella di sistema:
   "esente").

Dettagli e la correzione del fuso orario delle notifiche iOS, non ancora provata:
[mobile.md](mobile.md).

## Primo avvio

Punti più probabili da correggere, in ordine: il job Android (versioni SDK/NDK, `tauri android
build --apk --aab` insieme, nomi dei file prodotti); il bundle AppImage su Linux; l'import del
certificato Windows e gli argomenti `--config`; i passi del portachiavi macOS fatti da
tauri-action; il job **Draft release** (`generate_release_notes` su una bozza creata via API); il job **Update manifest** (i nomi
dei file caricati da tauri-action, che `scripts/updater-json.mjs` deve riconoscere: si ferma con
l'elenco di ciò che non ha trovato); Pages al primo deploy (prima abilita la sorgente nelle
impostazioni).

Prova prima con una pre-release. Il tag deve coincidere con la versione dei file (il workflow lo
controlla) e l'MSI accetta solo una pre-release numerica (`0.2.0-1`, non `0.2.0-test`):

```bash
git switch -c release-test
npm run release:version -- 0.2.0-1
git commit -am "chore: release test 0.2.0-1"
git tag v0.2.0-1
git push origin release-test v0.2.0-1
```

Poi cancella la bozza, il tag e il branch. Una versione con il trattino è una pre-release sia per
l'app, che non la propone mai, sia su GitHub, dove non diventa mai la release "latest"; **non
pubblicarla** comunque. In alternativa usa l'avvio manuale (*Actions > Release > Run workflow*),
che non controlla il tag e crea una bozza con la versione di `package.json`.

Per provare l'aggiornamento senza GitHub (server locale, build di debug):
[src-tauri/README.md](../src-tauri/README.md#aggiornamenti-solo-desktop).
