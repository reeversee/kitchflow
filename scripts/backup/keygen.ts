/**
 * npm run backup:keygen [-- <ruta>]
 *
 * Creates the owner's backup key pair (age X25519). The public part ("age1…") goes to GitHub so
 * the weekly backup can be encrypted; the private part stays only with the owner. Without it no
 * one (not even GitHub or us) can open the backups, so it must be kept in a password manager.
 */
import { existsSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { generateX25519Identity, identityToRecipient } from 'age-encryption'

const target = resolve(process.argv[2] ?? join(homedir(), 'kitchflow-backup-key.txt'))
if (existsSync(target)) {
  console.error(
    `\n✗ Ya existe ${target}. No se sobrescribe (perderías la clave de las copias anteriores).\n`,
  )
  process.exit(1)
}

const identity = await generateX25519Identity()
const recipient = await identityToRecipient(identity)
writeFileSync(
  target,
  [
    '# Clave privada de las copias de seguridad de KitchFlow.',
    '# Guárdala en tu gestor de contraseñas. Sin ella las copias no se pueden abrir.',
    '# No la subas a GitHub ni la compartas.',
    `# Clave pública (para GitHub): ${recipient}`,
    identity,
    '',
  ].join('\n'),
  { mode: 0o600 },
)

console.log(`
✓ Clave creada en: ${target}

1. Copia el contenido de ese archivo en tu gestor de contraseñas (y una copia en un lugar seguro).
2. En GitHub, repositorio privado de copias → Settings → Secrets and variables → Actions →
   pestaña "Variables" → New repository variable:
     Nombre: BACKUP_AGE_RECIPIENT
     Valor:  ${recipient}
`)
