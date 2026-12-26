import { existsSync, mkdtempSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import * as os from 'node:os'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'

const MIN_ELECTRON_SIZE_BYTES = 20 * 1024 * 1024

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDir, '..')
const unpackDir = path.join(projectRoot, 'release', 'win-unpacked')
const launcherExe = path.join(unpackDir, 'FloatPad.exe')
const coreExe = path.join(unpackDir, 'FloatPadCore.exe')
const iconPath = path.join(projectRoot, 'resources', 'icon.ico')

const cscCandidates = [
  'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',
  'C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe'
]

function findCsc() {
  for (const candidate of cscCandidates) {
    if (existsSync(candidate)) return candidate
  }
  throw new Error(`csc.exe not found. Checked:\n${cscCandidates.join('\n')}`)
}

function ensureCoreBinary() {
  if (!existsSync(unpackDir)) {
    throw new Error(`Missing unpacked directory: ${unpackDir}`)
  }

  if (existsSync(launcherExe)) {
    const size = statSync(launcherExe).size
    if (size > MIN_ELECTRON_SIZE_BYTES) {
      if (existsSync(coreExe)) {
        rmSync(coreExe, { force: true })
      }
      renameSync(launcherExe, coreExe)
      console.log(
        `[build-win-launcher] Moved Electron binary (${(size / 1024 / 1024).toFixed(1)} MB) -> FloatPadCore.exe`
      )
    }
  }

  if (!existsSync(coreExe)) {
    throw new Error(`Expected Electron core binary not found: ${coreExe}`)
  }

  const coreSize = statSync(coreExe).size
  if (coreSize <= MIN_ELECTRON_SIZE_BYTES) {
    throw new Error(
      `FloatPadCore.exe looks too small (${coreSize} bytes). Re-run electron-builder first.`
    )
  }
}

const launcherSource = `using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Windows.Forms;

namespace FloatPadLauncher
{
    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            string baseDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\\\', '/');
            string coreExe = Path.Combine(baseDir, "FloatPadCore.exe");

            if (!File.Exists(coreExe))
            {
                MessageBox.Show(
                    "\\u672a\\u627e\\u5230\\u4e3b\\u7a0b\\u5e8f FloatPadCore.exe\\uff1a\\n" + coreExe,
                    "FloatPad",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return 1;
            }

            try
            {
                string profileDir = Path.Combine(baseDir, "data", "chromium-profile");
                Directory.CreateDirectory(profileDir);

                List<string> finalArgs = new List<string>();
                bool hasNoSandbox = false;
                bool hasUserDataDir = false;

                if (args != null)
                {
                    foreach (string a in args)
                    {
                        if (string.Equals(a, "--no-sandbox", StringComparison.OrdinalIgnoreCase))
                        {
                            hasNoSandbox = true;
                        }
                        else if (a != null &&
                            (string.Equals(a, "--user-data-dir", StringComparison.OrdinalIgnoreCase) ||
                             a.StartsWith("--user-data-dir=", StringComparison.OrdinalIgnoreCase)))
                        {
                            hasUserDataDir = true;
                        }
                    }
                }

                if (!hasNoSandbox)
                {
                    finalArgs.Add("--no-sandbox");
                }
                if (!hasUserDataDir)
                {
                    finalArgs.Add("\\"--user-data-dir=" + EscapeQuotedContent(profileDir) + "\\"");
                }

                if (args != null)
                {
                    foreach (string a in args)
                    {
                        finalArgs.Add(QuoteArg(a));
                    }
                }

                ProcessStartInfo psi = new ProcessStartInfo(coreExe, string.Join(" ", finalArgs.ToArray()))
                {
                    WorkingDirectory = baseDir,
                    UseShellExecute = false
                };

                Process.Start(psi);
                return 0;
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "\\u542f\\u52a8 FloatPad \\u5931\\u8d25\\uff1a\\n" + ex.Message,
                    "FloatPad",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return 1;
            }
        }

        private static string EscapeQuotedContent(string value)
        {
            if (string.IsNullOrEmpty(value)) return "";
            StringBuilder sb = new StringBuilder();
            int backslashes = 0;
            for (int i = 0; i < value.Length; i++)
            {
                char c = value[i];
                if (c == '\\\\')
                {
                    backslashes++;
                }
                else if (c == '"')
                {
                    sb.Append('\\\\', backslashes * 2 + 1);
                    sb.Append('"');
                    backslashes = 0;
                }
                else
                {
                    sb.Append('\\\\', backslashes);
                    sb.Append(c);
                    backslashes = 0;
                }
            }
            sb.Append('\\\\', backslashes * 2);
            return sb.ToString();
        }

        private static string QuoteArg(string arg)
        {
            if (string.IsNullOrEmpty(arg)) return "\\"\\"";
            bool needsQuote = false;
            for (int i = 0; i < arg.Length; i++)
            {
                char c = arg[i];
                if (char.IsWhiteSpace(c) || c == '"')
                {
                    needsQuote = true;
                    break;
                }
            }
            if (!needsQuote) return arg;
            return "\\"" + EscapeQuotedContent(arg) + "\\"";
        }
    }
}
`

function compileLauncher() {
  const cscPath = findCsc()
  const tempDir = mkdtempSync(path.join(os.tmpdir(), 'floatpad-launcher-'))
  const sourceFile = path.join(tempDir, 'FloatPadLauncher.cs')

  try {
    writeFileSync(sourceFile, launcherSource, 'utf-8')
    const cscArgs = ['/nologo', '/target:winexe', '/optimize+']
    if (existsSync(iconPath)) {
      cscArgs.push(`/win32icon:${iconPath}`)
    }
    cscArgs.push(`/out:${launcherExe}`)
    cscArgs.push('/r:System.Windows.Forms.dll')
    cscArgs.push(sourceFile)

    const result = spawnSync(cscPath, cscArgs, {
      encoding: 'utf-8',
      windowsHide: true
    })

    if (result.stdout?.trim()) {
      console.log(result.stdout.trim())
    }
    if (result.stderr?.trim()) {
      console.error(result.stderr.trim())
    }
    if (result.error) {
      throw result.error
    }
    if (result.status !== 0) {
      throw new Error(`csc.exe exited with code ${result.status}`)
    }
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }

  if (!existsSync(launcherExe)) {
    throw new Error(`Launcher executable was not created: ${launcherExe}`)
  }

  const launcherSize = statSync(launcherExe).size
  console.log(
    `[build-win-launcher] Built native launcher FloatPad.exe (${(launcherSize / 1024).toFixed(1)} KB)`
  )
}

ensureCoreBinary()
compileLauncher()
