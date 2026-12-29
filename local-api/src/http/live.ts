import type { LocalPermission } from '@kore/contracts';
import type { WebSocket } from 'ws';
import type { Operator } from '../office/sign-in';

/** Tells open office screens what just happened. */
export class Live {
  private readonly open = new Map<WebSocket, () => Operator | null>();

  add(ws: WebSocket, who: () => Operator | null) {
    this.open.set(ws, who);
    ws.on('close', () => this.open.delete(ws));
    ws.on('error', () => ws.terminate());
    // Nothing is expected from the screen.
    ws.on('message', () => ws.close(1008));
  }

  /** Access is checked again for every message, because it can be taken away while a screen is open. */
  send(type: string, data: unknown, needs: LocalPermission = 'local.view') {
    for (const [ws, who] of this.open) {
      const o = who();
      if (!o) ws.close(4401);
      else if (o.permissions.includes(needs)) ws.send(JSON.stringify({ type, data }));
    }
  }

  changed = (what: string) => this.send('changed', what);
  close() {
    for (const ws of this.open.keys()) ws.close(1001);
  }
}
