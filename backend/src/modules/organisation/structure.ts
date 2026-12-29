import { Choice } from '../../common/validation/fields';
import { ListQueryDto } from '../../common/pagination';
import { conflict, invalid } from '../../common/errors';
import { RecordStatus } from '../../generated/prisma/client';

export class StructureQueryDto extends ListQueryDto {
  @Choice(RecordStatus, { optional: true }) status?: RecordStatus | null;
}

/** Refuses a parent that would put a record inside itself. */
export async function assertNoLoop(id: string, parentId: string | null | undefined, parentOf: (id: string) => Promise<string | null | undefined>) {
  for (let at = parentId, steps = 0; at; at = await parentOf(at)) {
    if (at === id || ++steps > 50) throw invalid('That would place this inside itself.', { parentId: 'Choose a different one.' });
  }
}

/** Explains exactly what must be moved before something can be archived. */
export function assertNothingInside(what: string, counts: Record<string, number>) {
  const left = Object.entries(counts).filter(([, n]) => n > 0).map(([label, n]) => `${n} ${label}${n === 1 || label.endsWith('s') ? '' : 's'}`);
  if (left.length) throw conflict(`This ${what} still has ${left.join(' and ')}. Move or archive them first.`);
}

export const codeTaken = () => conflict('That code is already used.', { code: 'This code is already used.' });
export const chooseFromList = (field: string, what: string) => invalid(`Choose a ${what} from the list.`, { [field]: `Choose a ${what} from the list.` });
