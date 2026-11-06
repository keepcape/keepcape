import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { platform } from 'node:os'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

const normalizeId = (value: string) => value.replace(/[\r\n\s]+/g, '').trim()

const queryWindows = async () => {
  const { stdout } = await execFileAsync(
    'reg.exe',
    ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid', '/reg:64'],
    { windowsHide: true },
  )
  const match = stdout.match(/MachineGuid\s+REG_\w+\s+(.+)/i)
  const id = normalizeId(match?.[1] ?? '')
  if (!id) {
    throw new Error('Windows MachineGuid not found')
  }
  return id
}

const queryDarwin = async () => {
  const { stdout } = await execFileAsync('ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'])
  const match = stdout.match(/"IOPlatformUUID"\s*=\s*"([^"]+)"/i)
  const id = normalizeId(match?.[1] ?? '')
  if (!id) {
    throw new Error('Darwin IOPlatformUUID not found')
  }
  return id
}

const queryLinux = async () => {
  const candidates = ['/var/lib/dbus/machine-id', '/etc/machine-id']
  for (const filePath of candidates) {
    try {
      const id = normalizeId(await readFile(filePath, 'utf8'))
      if (id) {
        return id
      }
    } catch {
      // try next source
    }
  }
  throw new Error('Linux machine-id not found')
}

const queryFreeBSD = async () => {
  try {
    const { stdout } = await execFileAsync('kenv', ['-q', 'smbios.system.uuid'])
    const id = normalizeId(stdout)
    if (id) {
      return id
    }
  } catch {
    // fall through to sysctl
  }
  const { stdout } = await execFileAsync('sysctl', ['-n', 'kern.hostuuid'])
  const id = normalizeId(stdout)
  if (!id) {
    throw new Error('FreeBSD host uuid not found')
  }
  return id
}

export const getMachineId = async () => {
  const current = platform()
  if (current === 'win32') {
    return queryWindows()
  }
  if (current === 'darwin') {
    return queryDarwin()
  }
  if (current === 'linux' || current === 'android') {
    return queryLinux()
  }
  if (current === 'freebsd') {
    return queryFreeBSD()
  }
  throw new Error(`Unsupported platform: ${current}`)
}
