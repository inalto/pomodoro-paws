# Piano: suoni personalizzati (miagolii dell'utente)

Stato: **Fasi 1, 2 e 3 fatte** (dicembre 2026; vedi §10, §11 e §12 per le differenze da questo piano).
Parte dai 15 miagolii inclusi estratti da
`audio/miaows.wav` (mp3 nell'app, alla stessa intensità, scelti a caso a fine sessione al posto
del miao sintetizzato). Obiettivo: l'utente aggiunge i propri suoni, che entrano nell'estrazione a
caso insieme ai nostri (Fase 1); più avanti può anche scegliere quali usare (Fase 2).

## 1. Esperienza utente (Impostazioni → Suoni)

Sotto la riga **Miao a fine sessione** (interruttore + **Prova**, che già suona un miagolio a caso)
si apre il gruppo **I tuoi miagolii**.

Fase 1, il minimo utile (aggiungi, ascolta, elimina):

- Per ogni suono: nome (il nome del file senza estensione, ripulito, max 40 caratteri), durata
  ("1,2 s"), **Ascolta**, **Elimina** (conferma: *Eliminare "{nome}"? Non si può annullare.*).
- **Aggiungi suono…**: un `<input type="file">` (funziona anche nella webview dell'app desktop,
  senza plugin). Più file insieme: ognuno è un'aggiunta separata, con il suo esito.
- Il suono si aggiunge subito, senza passaggi di conferma: silenzi iniziali e finali tolti in
  automatico, volume allineato ai nostri; se dura più di 5 s anche senza i silenzi si rifiuta.
  Si può sempre ascoltare ed eliminare.
- I suoni aggiunti entrano nell'estrazione a caso insieme ai 15 inclusi (mai lo stesso due volte
  di fila).

Fase 2:

- **Quali usare**: due opzioni radio, **Inclusi e miei** (predefinita) · **Solo i miei**.
  "Solo i miei" è disattivata finché non c'è almeno un suono tuo attivo.
- **Inclusi** (15 righe, compresse in un `<details>` "Miagolii inclusi (15)"): nome
  ("Miagolio 1"…), **Ascolta**, interruttore. L'ultimo attivo non si può spegnere
  (nota: *Tieni acceso almeno un miagolio.*). Interruttore anche su ogni suono tuo.
- Rinomina; trascinamento dei file sul gruppo (riquadro tratteggiato con *Rilascia qui i file
  audio*; il pulsante resta l'alternativa da tastiera).
- File più lungo del limite: invece del rifiuto, anteprima del taglio (*Il suono dura {n} s:
  verranno usati i primi 5 secondi.* con **Ascolta**, **Taglia e aggiungi** / **Annulla**).

Messaggi (in `src/i18n/it/settings.ts`, gruppo `sound.custom`):

| Caso | Testo |
| --- | --- |
| Nessun suono tuo | *Non hai ancora aggiunto suoni. Puoi usare file mp3, wav, ogg o m4a fino a 5 secondi.* |
| File troppo grande | *"{file}" pesa più di 10 MB: non è un miagolio.* |
| Non decodificabile | *"{file}" non è un audio che questo dispositivo sa leggere.* |
| Troppo corto / muto | *"{file}" è troppo corto o silenzioso.* |
| Troppo lungo (Fase 1) | *"{file}" dura {n} s anche senza i silenzi: il massimo è 5 secondi.* |
| Limite raggiunto | *Hai già 20 suoni: eliminane uno per aggiungerne altri.* |
| Doppione | *Questo suono c'è già: "{nome}".* |
| Spazio finito | *Non c'è spazio per salvare il suono.* |
| File sparito | riga con *File mancante* e solo **Elimina** |
| Fatto | *Aggiunto "{nome}".* (annuncio `aria-live`) |

Suoni per evento (inizio sessione, fine pausa) non in Fase 1: vedi Fase 3.

## 2. Formati, limiti, elaborazione

- **Accettati**: tutto ciò che `AudioContext.decodeAudioData` decodifica. In pratica wav e mp3
  ovunque; m4a/AAC e ogg dipendono dalla piattaforma (WebKitGTK su Linux senza i plugin
  GStreamer, Safari/WKWebView per ogg): il vero controllo è la decodifica, non l'estensione.
  Il selettore propone `.mp3,.wav,.ogg,.oga,.m4a,.aac`.
- **Peso file**: max 10 MB, controllato *prima* di leggere (`File.size` nel browser, metadati nel
  comando Rust). Un miagolio di 5 s pesa al massimo poche centinaia di KB anche in wav 48 kHz.
- **Durata**: si tolgono silenzi iniziali e finali (soglia −45 dBFS); poi min 0,15 s, max 5 s.
  Più lungo: in Fase 1 si rifiuta (il caso più comune, un miao seguito da silenzio, è già risolto
  dal taglio dei silenzi); in Fase 2 si propone il taglio ai primi 5 s, da ascoltare prima di
  confermare.
- **Numero**: max 20 suoni propri. Con il formato sotto sono al massimo ~4,8 MB in tutto.
- **Volume**: all'importazione si misura l'RMS dei 100 ms più forti e si calcola un `gain` che lo
  porta al livello dei miagolii inclusi (−11,2 dBFS: `scripts/split-meows.mjs` li allinea così),
  limitato perché il picco resti sotto −1 dBFS. Il `gain` è
  salvato nei metadati, i campioni non vengono moltiplicati (così in Fase 2 c'è un cursore).
- **Cosa si salva**: **non l'originale**, ma una copia ripulita: mono, 24 kHz, PCM 16 bit, WAV,
  tagliata, con dissolvenze di 5 ms ai bordi. Perché: peso noto e piccolo (≤ 240 KB), si decodifica
  ovunque, nessun encoder da portarsi dietro, e nessun metadato del file originale (tag ID3,
  copertine, nomi) finisce nell'app. L'encoder WAV è 30 righe di TypeScript puro.

## 3. Dove stanno i suoni

Le immagini dei personaggi aggiunti vivono nel blob delle preferenze (80 KB × 24). I suoni no:
sono 10 volte più grandi e le preferenze viaggiano con ogni salvataggio e con il backup.
**Raccomandato: una "libreria suoni" separata (file + indice) per piattaforma; nelle preferenze
solo le scelte.** Perché: file e metadati nascono e muoiono insieme, e le preferenze restano piccole.

Modello (`src/audio/library.ts`):

```ts
interface CustomSound {
  id: string;        // primi 16 caratteri esadecimali dello SHA-256 del WAV salvato (crypto.subtle.digest)
  name: string;      // ripulito come i nomi dei personaggi (FORBIDDEN_TEXT_RE), 1-40 caratteri
  durationMs: number;
  gain: number;      // 0.1-4
  addedAt: number;   // ms
  enabled: boolean;
}
interface SoundLibrary {
  list(): Promise<CustomSound[]>;
  read(id: string): Promise<ArrayBuffer | null>;
  add(wav: ArrayBuffer, meta: Omit<CustomSound, 'id'>): Promise<CustomSound>; // dedupe per id
  update(id: string, patch: Partial<Pick<CustomSound, 'name' | 'enabled' | 'gain'>>): Promise<void>;
  remove(id: string): Promise<void>;
}
```

- **Desktop, Android, iOS (Tauri)**: cartella `<app_data_dir>/sounds/`, file `<id>.wav` e
  `index.json`. Nuovi comandi Rust in `src-tauri/src/sounds.rs`: `sound_list`, `sound_read`,
  `sound_add`, `sound_update`, `sound_remove`, `sound_pick_read(path)`. I byte passano senza JSON:
  il comando riceve `tauri::ipc::Request` con corpo raw e restituisce `tauri::ipc::Response`.
  Il lato Rust accetta solo id `^[0-9a-f]{16}$` (mai un percorso), controlla che il corpo sia un
  WAV PCM 16 bit mono ≤ 300 KB e il limite di 20. I sei comandi vanno aggiunti all'elenco di
  `tauri_build::AppManifest::new().commands(&[...])` in `src-tauri/build.rs`: è da lì che nascono
  i permessi `allow-sound-list`, `allow-sound-read`, … (senza, `capabilities/main.json` non si
  costruisce). Nessun permesso del plugin `fs` alla finestra: solo `allow-sound-*` in
  `capabilities/main.json`. Nessun permesso in `mini.json`: la mini finestra non suona mai
  (`installShell()` in `App.vue`, l'unico che chiama `connectAudio()`, non gira nella mini).
- **Browser (wasm)**: IndexedDB, database `pk-sounds`, store `sounds` (blob + metadati nello
  stesso record). Non `localStorage`: ha ~5 MB per tutto lo storico e solo testo. Errore
  `QuotaExceededError` → *Non c'è spazio…*. Una volta sola, `navigator.storage.persist()` dopo la
  prima aggiunta, per ridurre il rischio che il browser svuoti i dati.
- **Mobile** (Fase 2): selettore già funzionante con `@tauri-apps/plugin-dialog` (percorsi `content://` e
  `file://` aperti da Rust come in `files.rs`). Niente trascinamento. Su Android l'audio parte solo
  a pagina attiva (docs/mobile.md): vale anche per i suoni propri.
- Cambi tra schede/finestre: `BroadcastChannel('pk-sounds')`; chi ascolta ricarica la lista.

Preferenze (Fase 2; `SoundPrefs`, in `src/types.ts` e `src/prefs.ts`):

```ts
meowSet: { source: 'all' | 'mine'; bundledOff: string[] }   // predefinito { source: 'all', bundledOff: [] }
```

Sanificazione in `normalize()` (il `merge` generico scarta gli array, quindi a mano): `source`
fuori dall'insieme → `'all'`; `bundledOff` solo id inclusi noti, senza doppioni; se li spegne
tutti → `[]`. A riproduzione: `'mine'` senza suoni propri attivi ricade su `'all'`.

Motore: `index.ts` non cambia (`engine.play('meow')`). In `engine.ts` la voce `meow` pesca da
un mazzo mescolato (mai lo stesso due volte di fila) che unisce inclusi attivi e propri attivi;
i buffer si decodificano alla prima richiesta e restano in memoria (20 × 5 s a 24 kHz ≈ 19 MB
float: accettabile, oppure solo i 4 prossimi del mazzo). Se nulla è pronto: miao sintetizzato.

## 4. Sicurezza e robustezza

- Il file è dato non fidato: peso controllato prima di leggerlo; si decodifica solo nella webview
  con `decodeAudioData` (nessun decoder nativo nostro); ciò che si salva è PCM rigenerato da noi.
- Nessun percorso dell'utente conservato; file chiamati con l'hash; mai eseguiti né aperti
  con altre app. Il nome è testo puro, ripulito, mostrato con interpolazione Vue (mai `v-html`).
- CSP: `media-src 'self' data: blob:` già consente i buffer; non serve aprire `connect-src`.
- Guasti: indice illeggibile → ricostruito dai file `.wav` presenti (nome "Suono 1"…); file
  mancante → riga *File mancante*; file senza voce nell'indice → cancellato all'avvio; scrittura
  atomica di `index.json` (file temporaneo + rename).

## 5. Backup ed esportazione

- **Non** nel backup dello storico: resta piccolo e leggibile, e oggi il browser lo tiene in 5 MB.
  Con "Includi impostazioni" viaggia solo `meowSet`.
- **Pacchetto suoni** separato, `pomodoro-paws-suoni-AAAA-MM-GG.pks.json`:
  `{ "pks": 1, "sounds": [{ "name", "gain", "wav": "<base64>" }] }` (JSON + base64 come
  `.pkc.json`, nessuna dipendenza zip; max ~6,5 MB). Pulsanti **Esporta i miei suoni** /
  **Importa suoni…**. All'importazione ogni suono ripassa da decodifica e controlli; i doppioni
  (stesso hash) si saltano; ci si ferma a 20 e si dice quanti ne sono rimasti fuori.
- **Comunità** (Fase 3, facoltativa): cartella `sounds/` nel repo dei personaggi, licenza
  CC BY 4.0 come i personaggi, solo registrazioni proprie; il pacchetto porta `author`/`license`.

## 6. Accessibilità e lingua

Tutto da tastiera: **Aggiungi suono…** è l'alternativa al trascinamento; ogni pulsante ha
`aria-label` col nome (*Ascolta: {nome}*, *Elimina: {nome}*); esiti in una regione `aria-live`;
focus riportato sulla riga successiva dopo un'eliminazione; nessun suono parte senza un clic;
tutto passa dal volume generale. Testi solo in `src/i18n/it` (unica lingua oggi), mai stringhe
nei componenti; durate con `Intl.NumberFormat('it')`.

## 7. Test

- Unit (vitest): taglio silenzi, `gain`, encoder WAV (andata e ritorno), sanificazione di
  `meowSet` e dei nomi, mazzo casuale (con `rand` iniettato), fallback a synth.
- Libreria: un fake in memoria con la stessa interfaccia (come `src/backend/fake.ts`); per
  IndexedDB test nel browser vero con Playwright.
- Rust: id non validi, corpo non WAV, oltre 300 KB, oltre 20, indice rovinato.
- E2E (Playwright + axe): aggiungi un wav di prova, ascolta, elimina (rinomina in Fase 2); file rifiutato col
  messaggio giusto; nessuna violazione axe nella sezione.
- A mano: Android e iOS (selettore, suono a pagina attiva), Linux (m4a rifiutato con garbo).

## 8. Fasi

| Fase | Contenuto | File | Stima |
| --- | --- | --- | --- |
| 1 ✔ fatta | Aggiungi (selettore file) / ascolta / elimina; i propri suoni entrano nell'estrazione con gli inclusi; taglio automatico dei silenzi, rifiuto oltre 5 s, gain, limiti; desktop + browser | `src/audio/library.ts` (+ `library-idb.ts`, `library-tauri.ts`), `src/audio/process.ts` (trim, gain, WAV), `engine.ts`, `meows.ts`, `SettingsPage.vue` (+ componente `CustomSounds.vue`), `i18n/it/settings.ts`, `src-tauri/src/sounds.rs`, `lib.rs`, `build.rs`, `capabilities/main.json`, test | 2-3 giorni |
| 2 ✔ fatta | "Inclusi e miei / Solo i miei" e interruttori (con `meowSet` in `src/prefs.ts`, `src/types.ts`), rinomina, trascinamento, taglio con anteprima, cursore volume per suono, pacchetto `.pks.json`, verifica Android/iOS, wiki Suoni/Sounds | sopra + `src/audio/pack.ts`, wiki | 3-4 giorni |
| 3 ✔ fatta | Suoni per evento (inizio sessione, fine pausa), condivisione con la comunità | `types.ts`, `prefs.ts`, `engine.ts`, Impostazioni, repo personaggi | 3-4 giorni |

## 9. Domande per il proprietario

1. **File più lunghi di 5 s: tagliare o rifiutare?** Consiglio: rifiutare in Fase 1 (dopo aver
   tolto i silenzi), proporre il taglio con anteprima in Fase 2.
2. **Limite di 5 s e 20 suoni vanno bene?** Consiglio: sì; un miao dura 1-2 s.
3. **Salvare l'originale o la copia ripulita?** Consiglio: solo la copia WAV 24 kHz mono.
4. **Suoni propri nel backup dello storico?** Consiglio: no, pacchetto separato in Fase 2.
5. **Il campanello dopo il miao (chime) resta anche con i suoni registrati?** Consiglio: sì,
   sempre: è ciò che fa notare la fine anche quando il miagolio è quasi inudibile.

## 10. Fase 1: com'è stata fatta, e dove differisce dal piano

File: `src/audio/process.ts` (decodifica, mono, taglio, limiti, `gain`, WAV, id),
`src/audio/library.ts` (interfaccia, scelta della piattaforma, avvisi di modifica con
`BroadcastChannel('pk-sounds')`), `library-idb.ts`, `library-tauri.ts`, `meows.ts` (mazzo unico con
i propri suoni), `engine.ts` (`previewOwnMeow`), `sounds.ts` (`playRecording`),
`src/components/CustomSounds.vue`, `i18n/it/settings.ts` (`sound.custom`),
`src-tauri/src/sounds.rs`, `lib.rs`, `build.rs`, `capabilities/main.json`, `Cargo.toml` (`sha2`,
già nell'albero tramite Tauri). Test: `src/audio/__tests__/{process,library,own-meows}.test.ts`,
`src/components/__tests__/CustomSounds.test.ts`, test Rust in `sounds.rs`,
`e2e/custom-sounds.spec.ts`. `index.ts` non è cambiato.

Differenze, e perché:

- **Comandi**: solo `sound_list`, `sound_read`, `sound_add`, `sound_remove`. `sound_update` (rinomina,
  interruttori) e `sound_pick_read` (selettore su mobile) servono alla Fase 2: non esistono finché
  nessuno li usa. Per lo stesso motivo l'interfaccia `SoundLibrary` non ha `update`.
- **`add`** restituisce `{ sound, duplicate }` (non solo il suono): la UI dice *Questo suono c'è già*
  anche quando il doppione lo scopre lo store. `list()` porta `missing` per la riga *File mancante*.
  Nome e `gain` viaggiano nell'header `x-pk-sound` (JSON con percent-encoding: gli header sono ASCII);
  `durationMs`, `addedAt` e l'id li calcola Rust dal WAV, senza fidarsi della webview.
- **Corpo di `sound_add`**: grezzo dove Tauri lo permette; su Android (dove Tauri non ha corpi grezzi)
  e dopo un ripiego su `postMessage` arriva come array JSON di byte, e Rust accetta anche quello
  (rifiutato senza leggerlo se ha più elementi del tetto). Tutti e quattro i comandi girano fuori dal
  thread principale (`async`).
- **Formato controllato da Rust**: esattamente l'intestazione di 44 byte scritta da `encodeWav`
  (RIFF/WAVE, PCM, mono, 24 kHz, 16 bit), 0,15–5 s; il tetto è quindi 240 044 byte, non 300 KB.
- **File senza voce nell'indice**: non si cancellano all'avvio ma si riprendono ("Suono N", quando si
  legge la lista), se sono WAV validi e il nome è il loro hash. Un file sparisce solo quando l'utente
  elimina un suono che l'indice nomina: `sound_remove` con un id che l'indice non conosce non tocca
  il disco. Indice che non si analizza (JSON rotto, senza versione): messo da parte come
  `index.json.bad-<ms>` (mai sopra un backup precedente) e ricostruito dai WAV (con `gain` 1, che dal
  file non si può ricavare); se non si riesce a spostarlo, non si scrive nulla. Indice che non si
  riesce a leggere (errore di I/O, file occupato) o scritto da una versione più nuova: lasciato
  com'è, e il comando risponde `io`. Una riga rovinata fa perdere solo quella riga. Anche il WAV si
  scrive con file temporaneo + rename.
- **Taglio**: si toglie prima la media (un offset DC non è suono né volume); poi finestre di 10 ms il
  cui **RMS** supera −45 dBFS (non il campione più forte: i picchi del fruscio di un microfono stanno
  ben sopra il suo RMS), più 20 ms di margine per lato (senza, gli attacchi morbidi e le code venivano
  tagliati); poi le dissolvenze di 5 ms. I limiti 0,15–5 s si controllano in **campioni** (3 600–120 000,
  gli stessi di Rust), non in millisecondi arrotondati.
- **File decodificato oltre 1 minuto**: rifiutato subito dopo la decodifica, prima di copiarne i
  campioni (*«{file}» dura più di un minuto: scegli un file con al massimo 5 secondi di suono.*). La
  decodifica stessa la fa la piattaforma per intero: un mp3 da 10 MB occupa comunque ~130 MB per un
  attimo.
- **Decodifica** con un `OfflineAudioContext` a 24 kHz: il ricampionamento lo fa la piattaforma;
  se un motore restituisce un'altra frequenza, c'è un ricampionatore lineare di riserva.
- **IndexedDB** conserva un `ArrayBuffer`, non un `Blob` (più semplice, va ovunque, anche in Safari
  in navigazione privata). La logica (controlli, doppioni, limite, errori) gira su un piccolo
  `RecordStore`; nei test unitari uno in memoria, l'IndexedDB vero nel test Playwright.
- **Posizione nella pagina**: il gruppo è dopo le tre righe campana / miao / tick, non subito sotto
  il miao: le tre righe sono un solo `v-for` e `SettingsPage.vue` è condiviso, quindi la modifica lì
  è di una riga.
- **Testi**: i nomi tra «» come nel resto dell'app (non tra virgolette dritte). Aggiunti, perché
  servivano: *Eliminato «{nome}».*, *Non sono riuscito a salvare «{file}». Riprova.*, *Non sono
  riuscito a eliminare il suono. Riprova.*, *Qui non posso conservare suoni tuoi: il browser non lo
  permette.* (solo nel browser senza IndexedDB), *Non riesco a leggere i tuoi suoni.* con **Riprova**
(lista non leggibile; **Aggiungi suono…** resta), *Non riesco a riprodurre «{nome}».*, *Aggiungo…*. La durata di un
  file rifiutato è arrotondata per eccesso al decimo ("5,04 s" diventa "5,1").
- **Ascolta** su un suono proprio lo suona da solo, senza il rintocco che segue il miao di fine
  sessione (che resta, come da domanda 5).
- **Wiki** Suoni/Sounds aggiornata già in Fase 1.

## 11. Fase 2: com'è stata fatta, e dove differisce dal piano

File nuovi: `src/audio/meow-ids.ts` (id `meow-01`…`meow-15`), `src/audio/trim.ts` (finestra di
taglio: calcoli e tasti), `src/audio/pack.ts` (pacchetto), `src/audio/sound-files.ts` (selettori e
salvataggio per piattaforma), `src/dropGuard.ts`, `src/components/{OwnSoundRow,BundledMeows,
SoundPack,TrimDialog}.vue`. Cambiati: `types.ts` e `prefs.ts` (`meowSet`), `meows.ts`
(`allowedSlots`, `setChoice`, `getBundled`), `engine.ts` (`previewBundledMeow`, `previewSamples`),
`library*.ts` (`update`), `process.ts` (`cleanName`, candidato al taglio, `FileTooLarge`),
`CustomSounds.vue`, `main.ts` (una riga), `i18n/it/settings.ts`; Rust: `sounds.rs`
(`sound_update`, `sound_pick_read`), `files.rs` (`export_sound_pack_to_file`,
`sound_pack_read_file`, `read_picked`, `json_target`), `windows.rs` (`stays_in_app`),
`sounds.ts` (`startRecording`), `messages.rs`, `lib.rs`, `build.rs`, `capabilities/main.json`,
`capabilities/sounds-mobile.json` (nuovo), `tauri.conf.json`. Test:
`src/audio/__tests__/{phase2,sound-files}.test.ts`, `src/components/__tests__/CustomSoundsPhase2.test.ts`,
`src/__tests__/dropGuard.test.ts`, aggiunte in `own-meows`, `prefs`, test Rust, e2e
`custom-sounds.spec.ts`. `index.ts` non è cambiato.

Differenze, e perché:

- **Acceso/spento dei suoni propri** sta nella libreria (`enabled` nell'indice / nel record), non
  in `meowSet`: nasce e muore con il suono. `meowSet` porta solo `source` e `bundledOff`, come da §3.
  La regola "l'ultimo acceso non si spegne" vale per i 15 inclusi (la stessa del sanificatore); i
  propri si possono spegnere tutti.
- **"Solo i miei"** è disattivata finché nessun suono proprio è acceso; se poi li spegni tutti (o
  mancano i file), la scelta resta salvata ma si pesca fra tutti quelli permessi, e la pagina mostra
  scelta **Inclusi e miei** con la nota *Per usare solo i tuoi, accendi almeno un suono tuo.*
- **Spenti**: non si caricano né si pescano, ma **Ascolta** li suona lo stesso.
- **Cursore volume**: modifica direttamente il `gain` salvato (10–400 %, 100 % = il file così
  com'è), confermato al rilascio (`change`), non a ogni passo.
- **Taglio**: non "i primi 5 s" ma una finestra di 5 s spostabile (trascinando sulla forma d'onda o
  col cursore *Inizio della selezione*: frecce 0,1 s, Pagina su/giù 1 s, Home/Fine). Testo quindi
  *Il suono dura {n} s: verranno usati 5 secondi. Sposta la selezione per scegliere quali.* Dentro
  la finestra si tolgono di nuovo i silenzi ai bordi. Si apre per file che senza silenzi durano più
  di 5 s e fino a 60 s (oltre, rifiuto come prima). Più file lunghi insieme: un dialogo alla volta.
  Il rifiuto "Troppo lungo" della Fase 1 non c'è più.
- **Pacchetto, importazione**: i WAV non passano da `decodeAudioData` ma dal parser WAV rigoroso
  (lo stesso formato di Rust) e vengono ricodificati da noi: stesso hash, nessun decoder di
  piattaforma su dati non fidati, e si può fare anche senza `AudioContext`. Il file si rifiuta intero
  oltre 6,5 MB (prima di `JSON.parse`), se non è un pacchetto, se è di una versione più nuova o se ha
  più di 20 voci; le voci rovinate si scartano una per una. I doppioni dentro lo stesso pacchetto
  contano come "già presenti". Il resoconto: *Importazione finita: N aggiunti, M già presenti,
  K scartati.* più, se serve, quanti sono rimasti fuori e perché (limite, spazio, errore).
  Esportazione: il pacchetto contiene solo `name`, `gain`, `wav` (non `enabled`): chi importa li
  trova accesi.
- **Pacchetto nell'app**: salvataggio con il dialogo di sistema e un comando dedicato
  `export_sound_pack_to_file`, che controlla la forma (solo `pks` 1 e `sounds`, al massimo 20 voci
  fatte solo di `name`/`gain`/`wav`, tetto di byte) e scrive solo un file `.json`: il nome si
  controlla sul percorso vero anche quando arriva come URL `file://` (iOS); `content://` solo su
  Android; un nome senza `.json` si rifiuta (*Il nome del file deve finire con .json…*), non si
  corregge. Lo stesso controllo vale ora per `export_character_to_file`. L'importazione usa
  `sound_pack_read_file`, che rifiuta senza leggerlo un file oltre 6,5 MB (`sound:large` → *pesa più
  di 6,5 MB*), come fa il browser dalla dimensione. Nel browser: download di un Blob e
  `<input type="file">`.
- **Trascinamento**: la finestra principale ha `dragDropEnabled: false`, così WebView2 consegna alla
  pagina i normali eventi HTML5 con i `File`; una guardia globale (`dropGuard.ts`) rifiuta tutto
  ciò che cade fuori dal gruppo (file, link, testo; il testo solo fuori dai campi di testo), perché
  la webview non navighi verso un file o un indirizzo trascinato. In più le due finestre accettano
  solo le pagine dell'app (`on_navigation` in `windows.rs`: `tauri://localhost`,
  `http(s)://tauri.localhost`, il dev server in sviluppo); ogni altra navigazione si annulla. I file
  non audio (per tipo o estensione) si rifiutano con il messaggio "non decodificabile". Sui
  telefoni il riquadro non c'è. **Non provato con un vero trascinamento dal sistema operativo**
  (solo test con eventi sintetici e test unitari della regola sulle origini).
- **Mobile**: `sound_pick_read` e il selettore di sistema (`plugin-dialog`) si usano solo su
  Android/iOS; altrove resta `<input type="file">`. Il comando esiste solo nelle build per
  telefono (`#[cfg(mobile)]`), il permesso sta in `capabilities/sounds-mobile.json` (finestra
  `main`, piattaforme `android`/`iOS`) e legge solo indirizzi `content://` (Android) o `file://`
  (iOS), mai un percorso semplice. **Non verificato su un dispositivo.**
- **Anteprima del taglio**: *Ascolta la selezione* ferma l'anteprima precedente prima di
  ripartire, e chiudere il dialogo (*Taglia e aggiungi*, *Annulla*, Esc, uscita dalla pagina) la
  ferma (`audio.stopPreview()`).
- **Salvataggio fallito** di un interruttore o del volume di un suono proprio: avviso *Non sono
  riuscito a cambiare il suono. Riprova.* e il controllo torna al valore salvato.
- **Testi aggiunti** oltre a quelli del piano: rinomina (*Nuovo nome per «{nome}»*, *Rinominato in
  «{nome}».*, *Scrivi un nome.*), *Oppure trascina qui i file.*, i testi del dialogo di taglio
  (*Inizio della selezione*, *Selezione: da … a …*, *Ascolta la selezione*), quelli del pacchetto
  (rifiuti e resoconto) e *Non sono riuscito a cambiare il suono. Riprova.* per un salvataggio fallito.
- **Interruttori**: lo stile globale `.switch` di `components.css`, come nelle altre impostazioni.

## 12. Fase 3: com'è stata fatta

Due scelte: quale suono suona all'**inizio del focus** e alla **fine della pausa** (breve o lunga),
e la condivisione dei pacchetti con la comunità. La sezione descrive quello che è stato fatto, verificato
sul codice.

Differenze dal progetto: nessuna nel comportamento. Nel componente l'elenco dei suoni propri ha tre stati
(`'loading' | 'ready' | 'failed'`: «non disponibile» è accorpato a «fallito», e in entrambi la voce si
chiama *Un suono tuo* e non c'è nota), e nel motore `prepareOne` e `peek` trovano un suono proprio
dal suo `id`.

### Suoni per evento

- **Modello**: `sound.eventSounds = { start, breakEnd }`, ognuno `'bell' | 'meow' | 'none' |
  'bundled:meow-NN' | 'own:<id esadecimale di 16 cifre>'`. **Non esiste `'default'`**: il
  comportamento di prima è un valore esplicito (`start: 'bell'`, `breakEnd: 'meow'`) e un'opzione
  "predefinita" duplicherebbe una delle altre. «Ripiego sul predefinito» vuol dire `EVENT_DEFAULT[evento]`.
  Il modulo `src/audio/event-sounds.ts` (`parseEventSound`, `eventSoundsPrefs`) valida e ripara;
  `normalize()` in `prefs.ts` lo applica come per `meowSet`. Un blob della 0.1.3 non ha il campo e
  ottiene i valori di prima.
- **`'none'` solo per la fine della pausa**: all'inizio del focus duplicherebbe l'interruttore della
  campana spento, e il sanificatore lo riporta a `'bell'`.
- **Interruttori**: ogni riga continua a regolare i propri eventi. «Suono all'inizio del focus» (chiave
  `bell`; prima «Campana…») decide se all'inizio suona qualcosa; «Suono a fine sessione» (chiave `meow`;
  prima «Miao…», dove «sessione» è ogni fase) regola la fine del focus e la fine della pausa, come
  sempre. La scelta dice solo **quale** suono. L'interruttore generale `enabled` spegne tutto. **Prova**
  salta gli interruttori ma suona il suono scelto.
- **La fine del focus resta sempre un miagolio a caso** (più il rintocco): il suo suono non si sceglie.
- **Rintocco**: ogni registrazione scelta (inclusa o propria) e il miagolio a caso sono seguiti dal
  rintocco, come a fine focus (domanda 5). La campana no, come prima. Per questo **Prova** accanto
  alla scelta suona esattamente ciò che suonerà; **Ascolta** nell'elenco resta la registrazione sola.
- **Un suono scelto suona anche se è spento nell'estrazione** (interruttore del suono, o inclusi spenti):
  l'interruttore riguarda la pesca a caso, una scelta esplicita è esplicita.
- **Suono sparito** (proprio eliminato, file mancante): a riproduzione si ripiega sul predefinito
  dell'evento, e Impostazioni lo dice (*Il suono scelto non c'è più…*, voce *Suono non trovato* o *(file
  mancante)*). La scelta salvata non si azzera mai da sola: gli id sono hash del contenuto, quindi un
  suono eliminato e poi reimportato da un pacchetto ripristina la scelta.
- **Attesa e ripiego**: se la registrazione scelta non è ancora decodificata quando l'evento arriva, si
  aspetta `EVENT_LOAD_WAIT_MS` (1,5 s); poi suona il predefinito dell'evento, e la registrazione che
  arriva tardi non suona (resta decodificata per la volta dopo). `stopAll` scarta un'attesa in corso.
  Il suono di fine pausa che parte in ritardo (la registrazione arrivata a 1,4 s, o il ripiego dopo 1,5 s)
  sposta con sé l'attesa dell'inizio del focus che parte da solo dopo 1,6 s (`meowLate` nel motore):
  l'inizio aspetta fino a `BELL_WAIT_MAX_SEC` più quel ritardo, cioè quanto avrebbe aspettato se il suono
  fosse partito subito.
- **Caricamento pigro**: vale ancora la regola di `meows.ts`, nulla si scarica né si decodifica prima
  del bisogno. Con una sessione in corso, in questa scheda e con i suoni accesi, si precarica solo la
  registrazione scelta per un evento il cui interruttore è acceso (`MeowBank.prepareOne`); il resto
  si carica quando serve (anche da **Prova**). Il gruppo dell'estrazione si precarica se serve ancora
  (fine focus, oppure un evento impostato su «Un miagolio a caso»). Aprire Impostazioni non carica audio.
  `MeowBank.peek` legge uno slot già decodificato senza caricare nulla.
- **Perché `setEndingPhase`**: `connect.test.ts` (già nel repository) si aspetta che la fine di una
  pausa chiami `engine.play('meow')` con un solo argomento, e non si poteva cambiare. In `index.ts` c'è
  quindi una sola riga in più, `engine.setEndingPhase(event.phase)` subito prima di quella chiamata:
  il motore dirotta quell'unico `'meow'` sul suono di fine pausa, una volta sola (`stopAll` e `force`
  la azzerano). Le tre chiamate `play('bell')` non cambiano: nel motore `'bell'` ora è «l'inizio del
  focus» e suona il suono scelto (anche il recupero della campana e l'avvio automatico). Il suono di
  inizio di una registrazione aspetta un miao con rintocco ancora in corso, come faceva la campana.
- **Schede**: suona solo la scheda che ha il blocco (`owner` in `index.ts`); `setEndingPhase` si chiama
  nello stesso gestore. Le anteprime non sono limitate.
- **Interfaccia**: nuovo `src/components/EventSounds.vue`, gruppo «Quale suono» sotto le righe degli
  interruttori: due elenchi (**Inizio del focus**, **Fine della pausa**), ognuno con **Prova** e voci
  *Campana*, *Un miagolio a caso*, *Nessun suono* (solo pausa), «Inclusi nell'app» (15) e «I tuoi suoni»
  (anche quelli spenti, non quelli con file mancante). Se l'interruttore generale o quello
  dell'evento è spento il testo dice *Ora non suona: «…» è spento.* (prima il generale), ma si può
  scegliere e provare lo stesso. I titoli dei gruppi
  non sono «I tuoi miagolii»: un `<optgroup>` ha ruolo ARIA `group`, e il test e2e del gruppo cerca quel nome.
  I nomi dei suoni propri si mostrano come testo, mai HTML.

### Condivisione con la comunità

- **Pacchetto**: due campi facoltativi a livello di pacchetto, `author` (testo ripulito come i nomi, al
  massimo 40 caratteri) e `license` (solo `CC-BY-4.0`). Esportazione: casella *Autore (facoltativo)* e
  una dichiarazione (*Le registrazioni sono mie: le condivido con licenza CC BY 4.0*); la
  dichiarazione senza un nome non esporta (*Per condividere con licenza CC BY 4.0, scrivi il nome
  dell'autore.*), senza dichiarazione non c'è `license`. I due valori non si salvano. Senza crediti il
  file è identico a prima. Importazione: il resoconto aggiunge *Suoni di «…», licenza CC BY 4.0.*
  come testo semplice, mai fidato.
- **Compatibilità, `pks` resta 1**: la 0.1.3 legge solo `pks` e `sounds` (più `wav`/`name`/`gain` di
  ogni voce) e ignora le altre chiavi: importa il pacchetto nuovo per intero, senza mostrare i crediti.
  Portare `pks` a 2 lo farebbe rifiutare (*viene da una versione più nuova*), la strada peggiore. Il
  controllo Rust `check_sound_pack` della 0.1.3 rifiuta invece le chiavi sconosciute, ma gira solo
  nell'esportazione, sul testo costruito dalla stessa app: la 0.1.3 non vede mai i crediti in
  esportazione, e l'importazione (`sound_pack_read_file`) legge soltanto. La nuova app estende
  `check_sound_pack` (`author`: 1–40 caratteri senza caratteri di controllo; `license`: esattamente
  `CC-BY-4.0`; `pks` e `sounds` obbligatori), altrimenti rifiuterebbe il suo stesso pacchetto. Il
  parser resta tollerante verso le chiavi sconosciute, e un test lo blocca.
- **Collegamento alla raccolta**: *Miagolii della comunità* apre
  `https://github.com/inalto/pomodoro-paws-characters/tree/main/sounds` come il collegamento ai
  personaggi (`target="_blank"`: nell'app lo apre il browser di sistema con il plugin opener, mentre
  `stays_in_app` in `windows.rs` annullerebbe una navigazione nella finestra). L'indirizzo è nella
  lista di `opener:allow-open-url` (`capabilities/main.json`) e il test Rust della lista lo legge da
  `COMMUNITY_SOUNDS_URL` in `pack.ts`.
- I file della cartella `sounds/` del repository dei personaggi si preparano a parte.
