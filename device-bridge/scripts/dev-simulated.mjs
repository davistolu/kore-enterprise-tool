import { spawn } from 'node:child_process';

// Runs the Device Bridge with pretend devices only, for development on a computer with no hardware.
const child = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'watch', 'src/main.ts'], { stdio: 'inherit', env: { ...process.env, KORE_BRIDGE_ADAPTERS: 'simulators' } });
child.on('exit', (code) => process.exit(code ?? 0));
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill(s));
