import { win32 } from 'node:path'
import { statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

// Never run a shell shim or pass a user-supplied command line to a shell.
// Windows npm installs place the native CLI inside a platform package.
export function candidatePaths(env, installs = []) {
  const paths = new Set()
  const from = (base, ...parts) => {
    if (base && /^[a-z]:[\\/]/i.test(base) && !base.includes('\0'))
      paths.add(win32.join(base, ...parts))
  }
  for (const root of installs) {
    for (const sub of ['app\\resources', 'resources']) {
      from(root, sub, 'codex.exe')
      from(root, sub, 'codex-cli', 'codex.exe')
      from(root, sub, 'codex-cli', 'bin', 'codex.exe')
      from(root, sub, 'codex', 'codex.exe')
      from(root, sub, 'codex', 'bin', 'codex.exe')
    }
  }
  from(env.USERPROFILE, '.local', 'bin', 'codex.exe')
  from(env.USERPROFILE, '.cargo', 'bin', 'codex.exe')
  from(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', 'codex.exe')
  const dirs = [
    ...new Set([
      env.APPDATA && win32.join(env.APPDATA, 'npm'),
      ...(env.PATH || '').split(';').map((s) => s.trim().replace(/^"|"$/g, '')),
    ]),
  ]
  for (const dir of dirs) {
    from(dir, 'codex.exe')
    const pkg = ['node_modules', '@openai', 'codex']
    for (const [arch, target] of [
      ['x64', 'x86_64'],
      ['arm64', 'aarch64'],
    ]) {
      // Newer npm packages use vendor/<target>/bin. Keep support for the
      // older vendor/<target>/codex layout without invoking a shell shim.
      for (const folder of ['bin', 'codex']) {
        const bin = ['vendor', target + '-pc-windows-msvc', folder, 'codex.exe']
        from(dir, ...pkg, 'node_modules', '@openai', 'codex-win32-' + arch, ...bin)
        from(dir, 'node_modules', '@openai', 'codex-win32-' + arch, ...bin)
        from(dir, ...pkg, ...bin)
      }
    }
  }
  return [...paths]
}

export function findCandidates() {
  if (process.platform !== 'win32') return []
  const installs = []
  // Only ask for the publisher's known app packages, not an inventory of apps.
  try {
    const shell = win32.join(
      process.env.SystemRoot,
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe',
    )
    const list = execFileSync(
      shell,
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-AppxPackage -Name OpenAI.Codex | Select-Object -ExpandProperty InstallLocation; Get-AppxPackage -Name OpenAI.ChatGPT-Desktop | Select-Object -ExpandProperty InstallLocation',
      ],
      {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 5000,
        maxBuffer: 16384,
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    )
    installs.push(
      ...list
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean),
    )
  } catch {
    /* App packages may be unavailable. Still try native PATH and npm installs. */
  }
  return candidatePaths(process.env, installs).filter((path) => {
    try {
      return statSync(path, { throwIfNoEntry: false })?.isFile()
    } catch {
      return false
    }
  })
}
