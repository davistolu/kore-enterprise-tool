import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';

export interface Mail {
  to: string;
  subject: string;
  /** Plain paragraphs. HTML is built from these, so nothing typed by a person is treated as markup. */
  lines: string[];
  button?: { label: string; url: string };
}

export abstract class Mailer {
  /** False when nothing can be sent, so links are copied and passed on by hand instead. */
  readonly on: boolean = true;
  abstract send(mail: Mail): Promise<void>;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function renderHtml(m: Mail): string {
  const button = m.button
    ? `<p style="margin:28px 0"><a href="${esc(m.button.url)}" style="background:#194332;color:#fff;padding:11px 20px;border-radius:6px;text-decoration:none;font-weight:600">${esc(m.button.label)}</a></p><p style="color:#6f6a62;font-size:13px">If the button doesn't work, copy this address into your browser:<br>${esc(m.button.url)}</p>`
    : '';
  return `<!doctype html><html><body style="margin:0;background:#fbf9f4;font-family:Outfit,Segoe UI,Arial,sans-serif;color:#191d31"><div style="max-width:560px;margin:32px auto;background:#fff;border:1px solid #ece9e2;border-radius:8px;padding:32px"><p style="font-weight:700;color:#194332;font-size:18px;margin-top:0">Korè Enterprise</p>${m.lines.map((l) => `<p style="line-height:1.55">${esc(l)}</p>`).join('')}${button}</div></body></html>`;
}

const renderText = (m: Mail) => [...m.lines, ...(m.button ? [`${m.button.label}: ${m.button.url}`] : [])].join('\n\n');

export class SmtpMailer extends Mailer {
  private readonly transport: Transporter;
  constructor(url: string, private readonly from: string) {
    super();
    this.transport = createTransport(url);
  }
  async send(m: Mail) {
    await this.transport.sendMail({ from: this.from, to: m.to, subject: m.subject, text: renderText(m), html: renderHtml(m) });
  }
}

/** For a server without an email service. It keeps nothing, because a message can hold a private link. */
export class NoMailer extends Mailer {
  override readonly on = false;
  async send() {}
}

/** Development only: saves each message as a web page instead of sending it. */
export class FileMailer extends Mailer {
  private readonly log = new Logger('Mail');
  constructor(private readonly dir: string) {
    super();
  }
  async send(m: Mail) {
    await mkdir(this.dir, { recursive: true });
    const file = path.join(this.dir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 6)}.html`);
    await writeFile(file, `<!-- To: ${esc(m.to)} | Subject: ${esc(m.subject)} -->\n${renderHtml(m)}`);
    this.log.log(`Email not sent (no SMTP_URL). Saved to ${file}`);
  }
}
