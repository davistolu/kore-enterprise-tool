import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ImageUp, Trash2, ZoomIn, ZoomOut } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@kore/ui/components/feedback/confirm-dialog';
import { Button } from '@kore/ui/components/ui/button';
import { Panel } from '@kore/ui/components/ui/display';
import { Dialog } from '@kore/ui/components/ui/overlay';
import { api, LARGEST_SEND } from '@kore/ui/services/api';
import { day, fullName } from '@kore/ui/utils/format';
import { useCan } from '@/hooks/use-session';
import type { Employee } from './types';

/** The time it changed is part of the address, so a new photo shows at once. */
export const photoOf = (e: { id: string; photoAt: string | null }, part: 'face' | 'full' = 'face') => (e.photoAt ? `/api/v1/employees/${e.id}/photo?part=${part}&v=${Date.parse(e.photoAt)}` : null);

const STAGE = 320;
/** The server refuses anything smaller: the face would print blurred. */
const SMALLEST = 300;
const LARGEST_FILE = 10 * 1024 * 1024;
const clamp = (n: number, min: number, max: number) => Math.min(Math.max(n, min), max);

export interface Picture { file: File; url: string; width: number; height: number }

export async function openPicture(file: File): Promise<Picture> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Choose a JPG, PNG or WebP picture.');
  if (file.size > LARGEST_FILE) throw new Error('That picture is larger than 10 MB. Choose a smaller one.');
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
    if (Math.min(img.naturalWidth, img.naturalHeight) < SMALLEST) throw new Error('That picture is too small to print clearly. Choose a larger one.');
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e instanceof DOMException ? new Error('That picture couldn’t be opened. Try another one.') : e;
  }
  return { file, url, width: img.naturalWidth, height: img.naturalHeight };
}

/** Room is left for the rest of what is sent with it. */
const LARGEST_PHOTO = LARGEST_SEND - 64 * 1024;
/** More dots than this and some phones can't draw it. */
const MOST_DOTS = 16_000_000;

/** The picture to send. A large one is redrawn smaller, because the server keeps a smaller copy anyway. The circle is measured in fractions, so it still fits. */
export async function photoToSend(p: Picture, size: number): Promise<File> {
  if (p.file.size <= LARGEST_PHOTO) return p.file;
  const img = new Image();
  img.src = p.url;
  await img.decode();
  const canvas = document.createElement('canvas');
  for (let scale = Math.min(1, Math.sqrt(MOST_DOTS / (p.width * p.height))); size * Math.min(p.width, p.height) * scale >= SMALLEST + 2; scale *= 0.8) {
    canvas.width = Math.floor(p.width * scale);
    canvas.height = Math.floor(p.height * scale);
    const c = canvas.getContext('2d')!;
    c.fillStyle = '#fff';
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.drawImage(img, 0, 0, canvas.width, canvas.height);
    const made = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
    if (made && made.size <= LARGEST_PHOTO) return new File([made], 'photo.jpg', { type: 'image/jpeg' });
  }
  throw new Error('That picture is too large to send this close up. Zoom out, or choose a smaller one.');
}

/** Move and zoom the picture until the face fills the circle. The circle is what goes on the ID card. */
export function Cropper({ picture: p, name, onSave, onClose }: { picture: Picture; name: string; onSave: (crop: { left: number; top: number; size: number }) => Promise<unknown>; onClose: () => void }) {
  const short = Math.min(p.width, p.height);
  const most = short / SMALLEST;
  const [zoom, setZoom] = useState(1);
  // Middle of the circle, in the picture's own pixels. Faces sit above the middle of a passport photo.
  const [at, setAt] = useState({ x: p.width / 2, y: p.height > p.width ? short / 2 + (p.height - short) * 0.25 : p.height / 2 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const drag = useRef<{ x: number; y: number } | null>(null);

  const side = short / zoom;
  const x = clamp(at.x, side / 2, p.width - side / 2);
  const y = clamp(at.y, side / 2, p.height - side / 2);
  const scale = STAGE / side;
  const move = (dx: number, dy: number) => setAt({ x: clamp(x - dx / scale, side / 2, p.width - side / 2), y: clamp(y - dy / scale, side / 2, p.height - side / 2) });

  const down = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY };
  };
  const moved = (e: PointerEvent) => {
    if (!drag.current) return;
    move(e.clientX - drag.current.x, e.clientY - drag.current.y);
    drag.current = { x: e.clientX, y: e.clientY };
  };
  const key = (e: KeyboardEvent) => {
    const step = { ArrowLeft: [8, 0], ArrowRight: [-8, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }[e.key];
    if (!step) return;
    e.preventDefault();
    move(step[0], step[1]);
  };
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await onSave({ left: (x - side / 2) / p.width, top: (y - side / 2) / p.height, size: side / short });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog
      open onOpenChange={(next) => { if (!next && !busy) onClose(); }} title={`${name}’s passport photo`} description="Drag the picture until the face fills the circle. The circle goes on the ID card." className="max-w-md"
      footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => void save()}>Save photo</Button></>}
    >
      <div
        role="application" aria-label="Position the photo. Use the arrow keys to move it." tabIndex={0} onPointerDown={down} onPointerMove={moved} onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)} onKeyDown={key}
        className="relative mx-auto cursor-grab touch-none overflow-hidden rounded-md bg-sunken select-none active:cursor-grabbing" style={{ width: STAGE, height: STAGE }}
      >
        <img src={p.url} alt="" draggable={false} className="absolute max-w-none" style={{ width: p.width * scale, height: p.height * scale, left: -(x - side / 2) * scale, top: -(y - side / 2) * scale }} />
        <div aria-hidden className="pointer-events-none absolute inset-0 rounded-full border-2 border-gold shadow-[0_0_0_200px_rgb(25_29_49/0.55)]" />
      </div>
      <label className="mx-auto mt-4 flex items-center gap-3 text-muted" style={{ width: STAGE }}>
        <ZoomOut className="size-4 shrink-0" />
        <input type="range" aria-label="Zoom" min={1} max={Math.min(most, 6)} step={0.01} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} disabled={most <= 1.01} className="h-1.5 w-full accent-brand" />
        <ZoomIn className="size-4 shrink-0" />
      </label>
      {error && <p role="alert" className="mt-4 rounded-md bg-danger-wash px-3 py-2 text-danger">{error}</p>}
    </Dialog>
  );
}

/** The passport photograph on an employee's record. */
export function PassportPhoto({ employee: e }: { employee: Employee }) {
  const can = useCan();
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [picture, setPicture] = useState<Picture | null>(null);
  const [removing, setRemoving] = useState(false);
  const [over, setOver] = useState(false);
  useEffect(() => () => { if (picture) URL.revokeObjectURL(picture.url); }, [picture]);

  const edit = can('employees.update') && e.status !== 'LEFT';
  const full = photoOf(e, 'full');
  const refresh = () => {
    for (const key of ['employees', 'id-cards', 'audit-logs']) void client.invalidateQueries({ queryKey: [key] });
  };
  const choose = (file: File | undefined) => {
    if (file) openPicture(file).then(setPicture, (err: Error) => toast.error(err.message));
  };
  const save = async (crop: { left: number; top: number; size: number }) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(crop)) form.append(k, String(v));
    form.append('photo', await photoToSend(picture!, crop.size));
    await api.upload(`/employees/${e.id}/photo`, form);
    refresh();
    setPicture(null);
    toast.success('Photo saved');
  };
  return (
    <Panel title="Passport photo">
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" aria-label="Passport photo" onChange={(ev) => { choose(ev.target.files?.[0]); ev.target.value = ''; }} />
      <div
        className={`flex flex-wrap items-center gap-5 rounded-md ${over ? 'outline-2 outline-offset-4 outline-brand' : ''}`}
        onDragOver={(ev) => { if (edit) { ev.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)} onDrop={(ev) => { ev.preventDefault(); setOver(false); if (edit) choose(ev.dataTransfer.files[0]); }}
      >
        {full ? <img src={full} alt={`${fullName(e)}’s passport photo`} className="max-h-48 w-36 rounded-md border border-line object-contain" /> : (
          <div className="grid h-44 w-36 place-items-center rounded-md border border-dashed border-line-strong bg-sunken px-3 text-center text-[13px] text-muted">No photo yet</div>
        )}
        <div className="min-w-48 flex-1 space-y-3">
          <p className="text-ink-soft">{e.photoAt ? `Added ${day(e.photoAt)}. It is used on ${e.firstName}’s ID card.` : `${e.firstName} needs one before an ID card can be made.`}</p>
          {edit && (
            <>
              <p className="text-[13px] text-muted">A clear picture of the face on a plain background. JPG, PNG or WebP, up to 10 MB.</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant={full ? 'secondary' : 'primary'} icon={<ImageUp />} onClick={() => input.current?.click()}>{full ? 'Replace' : 'Add photo'}</Button>
                {full && <Button size="sm" icon={<Trash2 />} onClick={() => setRemoving(true)}>Remove</Button>}
              </div>
            </>
          )}
        </div>
      </div>
      {picture && <Cropper key={picture.url} picture={picture} name={e.firstName} onSave={save} onClose={() => setPicture(null)} />}
      <ConfirmDialog open={removing} onOpenChange={setRemoving} title="Remove this photo?" body={`${e.firstName}’s ID card can’t be printed again until a new photo is added. Cards already printed still work.`} confirmLabel="Remove" danger success="Photo removed" onConfirm={() => api.delete(`/employees/${e.id}/photo`).then(refresh)} />
    </Panel>
  );
}
