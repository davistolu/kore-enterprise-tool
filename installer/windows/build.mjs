// Builds Kore-Office-Setup-<version>.exe: one file with the office server, its screens, the Device Bridge and Node inside.
// Needs Windows, and nothing installed beyond this repository: the C# compiler is part of Windows.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const here = import.meta.dirname;
const root = path.resolve(here, '../..');
const out = path.join(here, 'dist');
const stage = path.join(out, 'payload');
if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Build the Windows installer on 64-bit Windows.');

const node = (cwd, ...args) => execFileSync(process.execPath, args, { cwd: path.join(root, cwd), stdio: 'inherit' });
const { version } = JSON.parse(readFileSync(path.join(root, 'local-api/package.json'), 'utf8'));
rmSync(out, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });

if (!process.argv.includes('--packed-only')) {
  for (const p of ['contracts', 'link']) node(`packages/${p}`, 'node_modules/typescript/bin/tsc', '-p', 'tsconfig.build.json');
  node('local-api', 'build.mjs');
  node('device-bridge', 'build.mjs');
  node('local-web', 'node_modules/vite/bin/vite.js', 'build');
}

cpSync(path.join(root, 'local-api/dist/office-server.cjs'), path.join(stage, 'office-server.cjs'));
cpSync(path.join(root, 'device-bridge/dist/device-bridge.cjs'), path.join(stage, 'device-bridge.cjs'));
cpSync(path.join(root, 'local-web/dist'), path.join(stage, 'web'), { recursive: true });
cpSync(process.execPath, path.join(stage, 'node.exe'));
const licence = path.join(path.dirname(process.execPath), 'LICENSE');
if (existsSync(licence)) cpSync(licence, path.join(stage, 'node-LICENSE.txt'));
// The one part that can't be bundled: it calls Windows' own card reader service. Only its 64-bit Windows build is needed.
const koffi = path.join(root, 'device-bridge/node_modules/koffi');
for (const f of ['package.json', 'index.js', 'LICENSE.txt', 'build/koffi/win32_x64']) if (existsSync(path.join(koffi, f))) cpSync(path.join(koffi, f), path.join(stage, 'node_modules/koffi', f), { recursive: true, dereference: true });

const csc = path.join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
const info = path.join(out, 'Version.cs');
writeFileSync(info, `using System.Reflection;\n[assembly: AssemblyVersion("${version}.0")]\n[assembly: AssemblyFileVersion("${version}.0")]\n[assembly: AssemblyProduct("Korè Office")]\n[assembly: AssemblyCompany("Korè")]\n[assembly: AssemblyTitle("Korè Office")]\n`);
const compile = (exe, source, kind, refs, ...extra) => execFileSync(csc, ['/nologo', '/optimize+', '/warnaserror+', '/codepage:65001', '/platform:x64', `/target:${kind}`, `/out:${exe}`, ...refs.map((r) => `/reference:${r}.dll`), ...extra, path.join(here, source), info], { stdio: 'inherit' });
compile(path.join(stage, 'KoreService.exe'), 'KoreService.cs', 'exe', ['System.ServiceProcess']);

const zip = path.join(out, 'payload.zip');
// Windows' own tar can write zip files.
execFileSync(path.join(process.env.SystemRoot, 'System32/tar.exe'), ['-a', '-cf', zip, '-C', stage, '.'], { stdio: 'inherit' });
const exe = path.join(out, `Kore-Office-Setup-${version}.exe`);
compile(exe, 'KoreSetup.cs', 'winexe', ['System', 'System.Core', 'System.Drawing', 'System.Windows.Forms', 'System.ServiceProcess', 'System.IO.Compression', 'System.IO.Compression.FileSystem'], `/resource:${zip},payload.zip`, `/win32manifest:${path.join(here, 'app.manifest')}`);
for (const f of [zip, info]) rmSync(f);
rmSync(stage, { recursive: true });
console.log(`${exe} (${Math.round(statSync(exe).size / 1e6)} MB)`);
