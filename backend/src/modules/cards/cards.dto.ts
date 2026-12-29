import { ListQueryDto } from '../../common/pagination';
import { Choice, Flag, Id, Text } from '../../common/validation/fields';
import { CardStatus } from '../../generated/prisma/client';

export class CardQueryDto extends ListQueryDto {
  @Choice(CardStatus, { optional: true }) status?: CardStatus | null;
  @Id({ optional: true }) employeeId?: string | null;
}
export class ScanCardDto {
  @Id() employeeId: string;
  @Text({ max: 200, description: 'The reader to use, from the list of readers.' }) reader: string;
}
export class GiveCardDto {
  @Id() employeeId: string;
  @Id({ description: 'From the scan. Proves the card was really held to a reader.' }) readId: string;
  @Flag({ optional: true, description: 'Cancel the card they already have.' }) replace?: boolean | null;
}
export class CardReadersDto {
  @Id() employeeId: string;
}
export class CardStatusDto {
  @Choice(CardStatus) to: CardStatus;
  @Text({ min: 3, max: 300, description: 'Kept in the audit log.' }) reason: string;
  @Flag({ optional: true, description: 'When cancelling: also cancel the printed ID card. It is usually the same piece of plastic.' }) alsoIdCard?: boolean | null;
}
