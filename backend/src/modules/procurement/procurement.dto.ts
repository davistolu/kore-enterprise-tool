import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, ValidateNested } from 'class-validator';
import { ListQueryDto } from '../../common/pagination';
import { Choice, Code, Day, Decimal, Email, Id, Money, Text } from '../../common/validation/fields';
import { PurchaseOrderStatus, PurchaseRequestStatus } from '../../generated/prisma/client';

export class VendorDto {
  @Text({ max: 120 }) name: string;
  @Code() code: string;
  @Text({ optional: true, max: 200 }) supplies?: string | null;
  @Text({ optional: true, max: 80 }) contactName?: string | null;
  @Email({ optional: true }) email?: string | null;
  @Text({ optional: true, max: 30 }) phone?: string | null;
  @Text({ optional: true, max: 250 }) address?: string | null;
  @Text({ optional: true, max: 40 }) taxNumber?: string | null;
  @Text({ optional: true, max: 80 }) bankName?: string | null;
  @Text({ optional: true, max: 40 }) bankAccount?: string | null;
}
export class RequestQueryDto extends ListQueryDto {
  @Choice(PurchaseRequestStatus, { optional: true }) status?: PurchaseRequestStatus | null;
  @Id({ optional: true }) departmentId?: string | null;
}
export class OrderQueryDto extends ListQueryDto {
  @Choice(PurchaseOrderStatus, { optional: true }) status?: PurchaseOrderStatus | null;
  @Id({ optional: true }) vendorId?: string | null;
}
export class LineDto {
  @Text({ max: 200 }) name: string;
  @Decimal({ min: 0.01, max: 9_999_999 }) quantity: number;
  @Text({ optional: true, max: 20 }) unit?: string | null;
  @Money({ min: 0 }) price: number;
}
const Lines = () => (target: object, key: string) => {
  for (const d of [ApiProperty({ type: [LineDto] }), IsArray({ message: 'Add at least one item.' }), ArrayMinSize(1, { message: 'Add at least one item.' }), ArrayMaxSize(100), ValidateNested({ each: true }), Type(() => LineDto)]) d(target, key);
};
export class PurchaseRequestDto {
  @Text({ max: 120 }) title: string;
  @Text({ optional: true, max: 1000 }) reason?: string | null;
  @Id() departmentId: string;
  @Day({ optional: true }) neededBy?: string | null;
  @Lines() lines: LineDto[];
}
export class QuotationDto {
  @Id() vendorId: string;
  @Money({ min: 1 }) amount: number;
  @Day({ optional: true }) validUntil?: string | null;
  @Text({ optional: true, max: 300 }) note?: string | null;
}
export class PlaceOrderDto {
  @Id() vendorId: string;
  @Day({ optional: true }) expectedOn?: string | null;
  @Text({ optional: true, max: 1000 }) terms?: string | null;
  @Lines() lines: LineDto[];
}
export class ReceivedLineDto {
  @Id() lineId: string;
  @Decimal({ min: 0, max: 9_999_999 }) quantity: number;
}
export class ReceiptDto {
  @Day() receivedOn: string;
  @Text({ optional: true, max: 300 }) note?: string | null;
  @ApiProperty({ type: [ReceivedLineDto] })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ReceivedLineDto)
  lines: ReceivedLineDto[];
}
export class BillDto {
  @Text({ max: 120 }) title: string;
  @Money({ min: 1 }) amount: number;
  @Day() spentOn: string;
  @Id() categoryId: string;
}
export class ReasonTextDto {
  @Text({ min: 3, max: 300 }) reason: string;
}
