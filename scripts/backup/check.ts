/**
 * npm run backup:check -- <carpeta-de-la-copia> --key <archivo-de-clave>
 *
 * Opens a weekly backup downloaded from the private backups repository (files *.sql.gz.age),
 * decrypts it with the owner's key, restores it into a temporary in-memory database with all the
 * migrations, and checks it. Nothing is uploaded or written: this only says whether the backup can
 * be restored. Messages are in Spanish (the owner runs it).
 *
 * --write-sql (emergency restore only): after a successful check, also saves the decrypted
 * data.sql and auth.sql next to the backup so psql can load them. They are NOT encrypted.
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { Decrypter } from 'age-encryption'
import { restoreBackup, verifyBackup, type BackupManifest } from './restore.ts'

function fail(message: string): never {
  console.error(`\n✗ ${message}\n`)
  process.exit(1)
}

const args = process.argv.slice(2)
const writeSql = args.includes('--write-sql')
const keyAt = args.indexOf('--key')
const keyPath = keyAt >= 0 ? args[keyAt + 1] : undefined
const folder = args.find((a, i) => !a.startsWith('--') && !(keyAt >= 0 && i === keyAt + 1))
if (!folder || !existsSync(folder)) {
  fail('Indica la carpeta de la copia: npm run backup:check -- <carpeta> --key <archivo de clave>')
}

const files = readdirSync(folder)
const pick = (part: string) => files.find((f) => f.startsWith(`${part}.sql`))
const dataFile = pick('data')
const authFile = pick('auth')
if (!dataFile || !authFile) {
  fail(
    `En ${folder} faltan data.sql.gz.age o auth.sql.gz.age. ¿Es la carpeta de una copia descargada?`,
  )
}

let decrypter: Decrypter | null = null
if ([dataFile, authFile].some((f) => f.endsWith('.age'))) {
  if (!keyPath || !existsSync(keyPath))
    fail('Falta la clave: añade --key <ruta del archivo de clave>.')
  const identity = readFileSync(keyPath, 'utf8')
    .split(/\r?\n/)
    .find((l) => l.startsWith('AGE-SECRET-KEY-'))
  if (!identity) fail('El archivo de clave no contiene una clave «AGE-SECRET-KEY-…».')
  decrypter = new Decrypter()
  decrypter.addIdentity(identity)
}

// The manifest says what the job dumped: without it a backup missing a whole table would pass.
if (!files.includes('manifest.json')) fail(`En ${folder} falta manifest.json.`)
let manifest: BackupManifest
try {
  manifest = JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8')) as BackupManifest
} catch {
  fail('manifest.json está dañado.')
}
if (
  typeof manifest.format !== 'number' ||
  manifest.format < 2 ||
  !manifest.sha256?.['data.sql'] ||
  !manifest.sha256['auth.sql'] ||
  !manifest.tables ||
  typeof manifest.tables !== 'object' ||
  !Array.isArray(manifest.migrations)
) {
  fail('manifest.json es de un formato antiguo o incompleto: esta copia no se puede verificar.')
}

async function open(name: string): Promise<string> {
  let bytes: Uint8Array = readFileSync(join(folder!, name))
  if (name.endsWith('.age')) {
    try {
      bytes = await decrypter!.decrypt(bytes, 'uint8array')
    } catch {
      fail(
        `No se pudo descifrar ${name}: la clave no es la de esta copia o el archivo está dañado.`,
      )
    }
  }
  if (name.includes('.gz')) bytes = gunzipSync(bytes)
  const plain = name.replace(/\.age$/, '').replace(/\.gz$/, '')
  const expected = manifest.sha256[plain]
  if (!expected) fail(`manifest.json no tiene la huella de ${plain}.`)
  if (createHash('sha256').update(bytes).digest('hex') !== expected) {
    fail(`${plain} no coincide con la huella del manifiesto: el archivo está dañado.`)
  }
  return new TextDecoder().decode(bytes)
}

console.log(`Comprobando la copia ${manifest.created_at ?? folder}…`)
const data = await open(dataFile)
const auth = await open(authFile)
// The schema is not restored (the migrations rebuild it), but it must be intact too.
const schemaFile = pick('schema')
if (schemaFile) await open(schemaFile)
else if (manifest.sha256['schema.sql']) fail(`En ${folder} falta schema.sql.gz.age.`)
console.log('Descifrada. Restaurando en una base de datos temporal (puede tardar un poco)…')
const report = await restoreBackup({ data, auth })

const main = [
  'public.restaurants',
  'public.restaurant_memberships',
  'public.products',
  'public.inventory_movements',
  'public.suppliers',
  'public.purchase_orders',
  'public.checklist_runs',
  'public.temperature_records',
  'public.recipes',
  'public.schedule_entries',
  'public.audit_logs',
]
console.log(`\nCuentas de usuario: ${report.accounts}`)
for (const t of main) console.log(`${t.replace('public.', '').padEnd(26)} ${report.counts[t] ?? 0}`)
const total = Object.values(report.counts).reduce((a, b) => a + b, 0)
console.log(`Total de filas restauradas: ${total}`)

const verdict = verifyBackup(report, manifest)
for (const w of verdict.warnings) console.log(`  Aviso: ${w}`)
if (verdict.problems.length) {
  for (const p of verdict.problems) console.error(`  ✗ ${p}`)
  fail('La copia NO se puede dar por buena: está incompleta o no coincide con lo que se volcó.')
}
console.log('Todas las tablas coinciden con el manifiesto y no hay referencias rotas.')
console.log('\n✓ RESTAURACIÓN CORRECTA: la copia se puede restaurar y sus datos son coherentes.\n')

if (writeSql) {
  writeFileSync(join(folder, 'data.sql'), data, { mode: 0o600 })
  writeFileSync(join(folder, 'auth.sql'), auth, { mode: 0o600 })
  console.log(`Guardados data.sql y auth.sql en ${folder}.`)
  console.log('⚠ NO están cifrados: bórralos en cuanto termines la restauración.\n')
}
