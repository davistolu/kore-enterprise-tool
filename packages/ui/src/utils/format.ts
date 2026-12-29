import { format, formatDistanceToNowStrict } from 'date-fns';

export const number = (n: number) => n.toLocaleString('en-NG');
/** Naira, with kobo only when there are some. */
export const money = (n: number) => `${n < 0 ? '-' : ''}₦${Math.abs(n).toLocaleString('en-NG', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
/** ₦1.2m, for charts and tight places. */
export const shortMoney = (n: number) => `₦${n.toLocaleString('en-NG', { notation: 'compact', maximumFractionDigits: 1 }).toLowerCase()}`;
export const plural = (n: number, one: string, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;
export const day = (v: string | null | undefined) => (v ? format(new Date(v), 'd MMM yyyy') : '');
export const dayTime = (v: string | null | undefined) => (v ? format(new Date(v), 'd MMM yyyy, HH:mm') : '');
export const ago = (v: string) => (Date.now() - Date.parse(v) < 45_000 ? 'just now' : `${formatDistanceToNowStrict(new Date(v))} ago`);
export const fullName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');

/** "Chrome on Windows" from a browser's long description. */
export function deviceName(ua: string | null): string {
  if (!ua) return 'Unknown device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const system = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'unknown system';
  return `${browser} on ${system}`;
}

/** A time by the office clock, whatever zone this computer is set to. */
export const clockTime = (v: string | null | undefined, timeZone?: string) => (v ? new Date(v).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone }) : '');
export const duration = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`);
