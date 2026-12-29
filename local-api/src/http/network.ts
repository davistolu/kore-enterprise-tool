import { BlockList, isIP } from 'node:net';
import type { IncomingMessage } from 'node:http';

const local = new BlockList();
local.addSubnet('127.0.0.0', 8);
local.addAddress('::1', 'ipv6');
const office = new BlockList();
for (const [net, bits] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['169.254.0.0', 16]] as const) office.addSubnet(net, bits);
office.addSubnet('fc00::', 7, 'ipv6');
office.addSubnet('fe80::', 10, 'ipv6');

const plain = (ip: string) => ip.replace(/^::ffff:(?=\d+\.)/, '').replace(/%.*$/, '').replace(/^\[|\]$/g, '');
const inside = (list: BlockList, ip: string) => {
  const v = isIP(ip);
  return v !== 0 && list.check(ip, v === 6 ? 'ipv6' : 'ipv4');
};

export const isThisComputer = (ip: string) => inside(local, plain(ip));
export const isOfficeNetwork = (ip: string) => isThisComputer(ip) || inside(office, plain(ip));

/**
 * Why a request is turned away, or null to let it in. Judged on the real connection, never on a header,
 * and only for names this server is known by, so a web page elsewhere can't trick a browser into reaching it.
 */
export function refusal(req: IncomingMessage, o: { names: string[]; secure: boolean; allowPlainLan: boolean }): string | null {
  const from = req.socket.remoteAddress ?? '';
  if (!isOfficeNetwork(from)) return 'Only computers on the office network can use this.';
  let host = '';
  try {
    host = new URL(`http://${req.headers.host}`).hostname.toLowerCase();
  } catch {
    // Left empty, so it is refused below.
  }
  if (!host || (!o.names.includes(host) && !isOfficeNetwork(host))) return 'This server isn’t known by that name.';
  if (!o.secure && !o.allowPlainLan && !isThisComputer(from)) return 'Use the https:// address of this server.';
  return null;
}
