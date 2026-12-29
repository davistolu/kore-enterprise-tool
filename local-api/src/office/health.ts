import { statfs } from 'node:fs/promises';
import { cpus, freemem, totalmem } from 'node:os';

const times = () => cpus().reduce((t, c) => ({ idle: t.idle + c.times.idle, all: t.all + Object.values(c.times).reduce((a, b) => a + b, 0) }), { idle: 0, all: 0 });
const percent = (v: number) => Math.min(100, Math.max(0, Math.round(v)));

/** How hard this computer is working. Processor use is the average since the last call. */
export class Machine {
  private last = times();

  async read(dataDir: string) {
    const now = times();
    const all = now.all - this.last.all;
    const cpuPercent = all ? percent(100 - ((now.idle - this.last.idle) / all) * 100) : 0;
    if (all > 5_000) this.last = now;
    const disk = await statfs(dataDir).catch(() => null);
    return { cpuPercent, memoryPercent: percent((1 - freemem() / totalmem()) * 100), diskPercent: disk?.blocks ? percent((1 - disk.bavail / disk.blocks) * 100) : null };
  }
}
