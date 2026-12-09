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
   `Cargo.lock` e `src-tauri/tauri.conf.json` se ha la chiave `"version"` (oggi non ce l'ha:
   Tauri usa la versione di Cargo). `npm run release:version -- --print` mostra cosa contiene
   ogni file, `--check 0.2.0` fallisce se qualcosa differisce (lo usa il workflow di release).
3. Commit e tag:

   ```bash
   git commit -am "chore: release 0.2.0"
   git tag v0.2.0
   git push origin main v0.2.0
   ```

4. Sul tag parte il workflow **Release**. Per prima cosa controlla che tag e versioni
   coincidano e, se no, si ferma con un messaggio chiaro (correggi, cancella il tag con
   `git tag -d v0.2.0 && git push origin :refs/tags/v0.2.0` e ricrealo).
5. Aspetta la matrice: Windows x64 (NSIS `.exe` e `.msi`), macOS arm64 e x64 (`.dmg`), Linux x64
   (`.AppImage`, `.deb`, `.rpm`) e il job Android sperimentale (`.apk`, `.aab`).
6. In *Releases* trovi una **bozza** "Pomodoro Paws v0.2.0" con le note generate. Scarica e prova
   almeno un installer, rivedi le note e premi **Publish**. Anche l'avvio manuale (*Actions >
   Release > Run workflow*) crea una bozza, con la versione di `package.json`.

Impostazioni del repository, una tantum: *Settings > Actions > General > Workflow permissions*
su "Read and write permissions" (serve a creare la bozza) e *Settings > Pages > Source* su
"GitHub Actions" (per il sito).

## Sito (Pages)

A ogni push su `main` il workflow **Pages** pubblica `site/` (la landing page) alla radice e la
versione browser dell'app sotto `/app/`. Finché `site/` non esiste l'app è pubblicata alla radice.

## Segreti

Tutti facoltativi. Se mancano la build non fallisce: quella piattaforma esce semplicemente non
firmata. Si aggiungono in *Settings > Secrets and variables > Actions*.

| Segreto | A cosa serve | Dove si ottiene |
| --- | --- | --- |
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

Il progetto Android (`src-tauri/gen/android`) non è nel repository, quindi il job esegue ogni
volta `tauri android init`, copia le icone da `src-tauri/icons/android` e aggiunge il permesso
`USE_EXACT_ALARM` descritto in [mobile.md](mobile.md). La documentazione di Tauri consiglia di
mettere in repository la cartella generata: quando la build funziona su un runner, fallo e togli
i passi di init e di patch. Il job è `continue-on-error`: non può bloccare una release.

## iOS (manuale, non in CI)

iOS richiede un account Apple Developer a pagamento, quindi la CI non lo costruisce. Su un Mac
con Xcode:

1. `npx tauri ios init` (una volta), poi `npx tauri icon src-tauri/app-icon.svg --ios-color "#fbf3e6"`.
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
certificato Windows e l'argomento `--config`; i passi del portachiavi macOS fatti da
tauri-action; la combinazione `generateReleaseNotes` + bozza; Pages al primo deploy (prima
abilita la sorgente nelle impostazioni). Prova prima con un tag usa e getta come `v0.0.1-test` e
cancella poi la bozza.
