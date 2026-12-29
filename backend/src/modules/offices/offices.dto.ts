import { OFFICE_COMMANDS, type OfficeCommandName } from '@kore/contracts';
import { ListQueryDto } from '../../common/pagination';
import { Choice, Flag, Id, Text } from '../../common/validation/fields';
import { DevicePurpose, InboxStatus } from '../../generated/prisma/client';

export class CreateOfficeDto {
  @Text({ max: 80 }) name: string;
  @Id() branchId: string;
}
export class RenameOfficeDto {
  @Text({ max: 80 }) name: string;
}
export class PairDto {
  @Text({ max: 20 }) code: string;
  @Text({ max: 400 }) publicKey: string;
  @Text({ max: 100 }) hostName: string;
  @Text({ max: 40 }) version: string;
}
const COMMAND_NAMES = Object.fromEntries(Object.keys(OFFICE_COMMANDS).map((k) => [k, k])) as Record<OfficeCommandName, OfficeCommandName>;
export class CommandDto {
  @Choice(COMMAND_NAMES) name: OfficeCommandName;
}
export class DeviceDto {
  @Text({ max: 80 }) name: string;
  @Choice(DevicePurpose) purpose: DevicePurpose;
  @Id({ optional: true }) locationId?: string | null;
  @Flag() enabled: boolean;
}
export class ProblemQueryDto extends ListQueryDto {
  @Choice(InboxStatus, { optional: true }) status?: InboxStatus | null;
}
export class ResolveDto {
  @Choice({ APPLY: 'APPLY', IGNORE: 'IGNORE' }) decision: 'APPLY' | 'IGNORE';
  @Text({ min: 3, max: 300 }) reason: string;
}
export class LogQueryDto extends ListQueryDto {
  @Choice({ INFO: 'INFO', WARNING: 'WARNING', ERROR: 'ERROR' }, { optional: true }) level?: string | null;
}
