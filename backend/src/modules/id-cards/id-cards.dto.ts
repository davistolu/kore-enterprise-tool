import { ListQueryDto } from '../../common/pagination';
import { Choice, Day, Id, Text, Whole } from '../../common/validation/fields';
import { IdCardStatus, PrintStatus } from '../../generated/prisma/client';
import { DEFAULT_TEMPLATE, TEMPLATES } from './card-art';

const Designs = Object.fromEntries(Object.keys(TEMPLATES).map((k) => [k, k]));

export class IdCardQueryDto extends ListQueryDto {
  @Choice(IdCardStatus, { optional: true }) status?: IdCardStatus | null;
  @Id({ optional: true }) employeeId?: string | null;
}
export class CreateIdCardDto {
  @Id() employeeId: string;
  @Day({ description: 'Last day the card is good for.' }) validUntil: string;
  @Choice(Designs, { optional: true, description: `Card design. ${DEFAULT_TEMPLATE} when left out.` }) template?: string | null;
}
export class PrintDto {
  @Id({ description: 'The printer to use.' }) deviceId: string;
  @Whole({ min: 1, max: 5 }) copies: number;
}
export class ReasonDto {
  @Text({ min: 3, max: 300, description: 'Kept in the audit log.' }) reason: string;
}
export class PrintQueryDto extends ListQueryDto {
  @Choice(PrintStatus, { optional: true }) status?: PrintStatus | null;
  @Id({ optional: true }) idCardId?: string | null;
}
