// EMULATORE ANDROID DEL PROGETTO — SDK LOCALE, ELIMINABILE.
//
//   node scripts/android.mjs avvia            # avvia l'AVD e fa adb reverse :3000
//   node scripts/android.mjs dimensione 360 640 320   # larghezza altezza dpi
//   node scripts/android.mjs dimensione auto  # torna alla misura dell'AVD
//   node scripts/android.mjs stato
//   node scripts/android.mjs stop
//
// PERCHÉ COSÌ. SDK, AVD e immagini stanno in `.android-sdk/` dentro il progetto
// (git-ignored): si cancellano con `rm -rf .android-sdk` senza toccare il resto
// della macchina. `ANDROID_USER_HOME` punta lì anche l'AVD, che altrimenti
// finirebbe in `%USERPROFILE%\.android`.
//
// RISORSE. L'AVD nasce con 2 GB di RAM, 2 core, GPU host (`-gpu host`: disegna
// la GPU del PC invece di emularla in software, che è la voce che mangia una
// CPU intera), niente audio e niente animazione di boot. La RISOLUZIONE non è
// fissata nell'AVD: si cambia a runtime con `wm size`/`wm density`, così le
// prove a 320/360/390 px si fanno sullo stesso emulatore (è l'unico modo per
// provare più densità senza scaricare un'immagine per dispositivo).
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SDK = path.join(ROOT, '.android-sdk')
const AVD = 'pwa-test'
const EMULATOR = path.join(SDK, 'emulator', 'emulator.exe')
const ADB = path.join(SDK, 'platform-tools', 'adb.exe')

const env = {
  ...process.env,
  ANDROID_HOME: SDK,
  ANDROID_SDK_ROOT: SDK,
  ANDROID_USER_HOME: path.join(SDK, 'home'),
  // L'emulatore cerca l'AVD qui, non in ANDROID_USER_HOME: senza questa riga
  // risponde «Unknown AVD name» anche se avdmanager l'ha appena creato.
  ANDROID_AVD_HOME: path.join(SDK, 'home', 'avd'),
  PATH: `${path.join(SDK, 'platform-tools')}${path.delimiter}${path.join(SDK, 'emulator')}${path.delimiter}${process.env.PATH ?? ''}`,
}

const adb = (args, opzioni = {}) => spawnSync(ADB, args, { env, encoding: 'utf8', ...opzioni })
const piu = (n) => String(n)

function senzaSdk() {
  if (!fs.existsSync(EMULATOR) || !fs.existsSync(ADB)) {
    console.error('SDK Android assente: manca .android-sdk/emulator o .android-sdk/platform-tools.')
    console.error('Vedi scripts/README.md (sezione emulatore): si reinstalla con sdkmanager.')
    process.exit(1)
  }
}

function avvia() {
  senzaSdk()
  const gia = adb(['devices']).stdout ?? ''
  if (gia.includes('emulator-')) {
    console.log('Emulatore già in esecuzione.')
  } else {
    const log = fs.openSync(path.join(SDK, 'logs', 'emulatore.log'), 'a')
    const p = spawn(EMULATOR, [
      '-avd', AVD,
      '-no-audio',
      '-no-boot-anim',
      '-no-snapshot-save',
      '-memory', '2048',
      '-cores', '2',
      '-gpu', 'host',
      '-netdelay', 'none',
      '-netspeed', 'full',
    ], { env, detached: true, stdio: ['ignore', log, log] })
    p.unref()
    console.log(`Emulatore avviato (pid ${p.pid}); attesa del boot…`)
  }

  const scadenza = Date.now() + 240_000
  for (;;) {
    const boot = adb(['shell', 'getprop', 'sys.boot_completed']).stdout?.trim()
    if (boot === '1') break
    if (Date.now() > scadenza) {
      console.error('Boot non completato in 4 minuti: vedi .android-sdk/logs/emulatore.log')
      process.exit(1)
    }
    spawnSync(process.execPath === '' ? 'node' : 'node', ['-e', 'setTimeout(()=>{},3000)'])
  }
  // La porta 3000 della macchina è la stessa del dev server: dentro l'emulatore
  // `localhost:3000` è il telefono, quindi la si rimappa.
  adb(['reverse', 'tcp:3000', 'tcp:3000'])
  console.log('Pronto: apri Chrome nell\'emulatore su http://localhost:3000')
}

function dimensione(larghezza, altezza, dpi) {
  senzaSdk()
  if (larghezza === 'auto') {
    adb(['shell', 'wm', 'size', 'reset'])
    adb(['shell', 'wm', 'density', 'reset'])
    console.log('Misura e densità riportate ai valori dell\'AVD.')
    return
  }
  const w = Number(larghezza)
  const h = Number(altezza)
  if (!Number.isFinite(w) || !Number.isFinite(h)) {
    console.error('uso: node scripts/android.mjs dimensione 360 640 [dpi]')
    process.exit(1)
  }
  adb(['shell', 'wm', 'size', `${w}x${h}`])
  if (dpi) adb(['shell', 'wm', 'density', piu(Number(dpi))])
  console.log(`Schermo: ${w}×${h}${dpi ? ` @ ${dpi} dpi` : ''}`)
}

function stato() {
  senzaSdk()
  const out = adb(['devices']).stdout ?? ''
  const acceso = out.includes('emulator-')
  console.log(acceso ? 'Emulatore acceso.' : 'Emulatore spento.')
  if (acceso) {
    console.log('size:', adb(['shell', 'wm', 'size']).stdout?.trim())
    console.log('density:', adb(['shell', 'wm', 'density']).stdout?.trim())
    console.log('reverse:', adb(['reverse', '--list']).stdout?.trim() || 'nessuno')
  }
}

function stop() {
  senzaSdk()
  adb(['emu', 'kill'])
  console.log('Spegnimento richiesto.')
}

const [comando, ...resto] = process.argv.slice(2)
switch (comando) {
  case 'avvia': avvia(); break
  case 'dimensione': dimensione(resto[0], resto[1], resto[2]); break
  case 'stato': stato(); break
  case 'stop': stop(); break
  default:
    console.log('uso: node scripts/android.mjs avvia | dimensione <w> <h> [dpi] | stato | stop')
    process.exit(1)
}
