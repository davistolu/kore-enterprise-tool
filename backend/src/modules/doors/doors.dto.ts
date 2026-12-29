import { ApiProperty, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsInt, Matches, Max, Min, ValidateNested } from 'class-validator';
import { ListQueryDto } from '../../common/pagination';
import { Choice, Code, Day, Id, Ids, Moment, Text, Whole } from '../../common/validation/fields';
import { CardNeed, DoorMode } from '../../generated/prisma/client';
import { StructureQueryDto } from '../organisation/structure';

export class DoorQueryDto extends StructureQueryDto {
  @Id({ optional: true }) branchId?: string | null;
}
export class CreateDoorDto {
  @Text({ max: 80 }) name: string;
  @Code() code: string;
  @Id() branchId: string;
  @Id({ optional: true }) locationId?: string | null;
  @Id({ optional: true, description: 'The door controller it is wired to.' }) controllerId?: string | null;
  @Whole({ min: 1, max: 64, description: 'Which door connection on the controller.' }) controllerDoor: number;
  @Choice(CardNeed) needs: CardNeed;
}
export class UpdateDoorDto extends PartialType(CreateDoorDto) {}
export class DoorModeDto {
  @Choice(DoorMode) mode: DoorMode;
  @Text({ min: 3, max: 300, description: 'Kept in the audit log.' }) reason: string;
}

export class CreateZoneDto {
  @Text({ max: 80 }) name: string;
  @Code() code: string;
  @Id() branchId: string;
  @Ids({ max: 100 }) doorIds: string[];
}
export class UpdateZoneDto extends PartialType(CreateZoneDto) {}

const Clock = () => Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Enter a time such as 08:00.' });
export class WindowDto {
  @ApiProperty({ type: [Number], description: '1 is Monday, 7 is Sunday.' })
  @IsArray() @ArrayMinSize(1, { message: 'Choose at least one day.' }) @ArrayUnique() @IsInt({ each: true }) @Min(1, { each: true }) @Max(7, { each: true })
  days: number[];
  @ApiProperty({ example: '08:00' }) @Clock() from: string;
  @ApiProperty({ example: '18:00' }) @Clock() to: string;
}
export class CreateHoursDto {
  @Text({ max: 80 }) name: string;
  @Code() code: string;
  @ApiProperty({ type: [WindowDto] })
  @IsArray() @ArrayMinSize(1, { message: 'Add at least one time.' }) @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => WindowDto)
  windows: WindowDto[];
}
export class UpdateHoursDto extends PartialType(CreateHoursDto) {}

export class RuleQueryDto extends ListQueryDto {
  @Choice({ CURRENT: 'CURRENT', ENDED: 'ENDED' }, { optional: true }) state?: 'CURRENT' | 'ENDED' | null;
  @Id({ optional: true, description: 'Includes what they get through their department.' }) employeeId?: string | null;
  @Id({ optional: true, description: 'Includes zones the door is in.' }) doorId?: string | null;
}
export class CreateRuleDto {
  @Id({ optional: true }) employeeId?: string | null;
  @Id({ optional: true }) departmentId?: string | null;
  @Id({ optional: true }) doorId?: string | null;
  @Id({ optional: true }) zoneId?: string | null;
  @Id({ optional: true }) hoursId?: string | null;
  @Moment({ optional: true }) validFrom?: string | null;
  @Moment({ optional: true }) validUntil?: string | null;
  @Text({ optional: true, max: 300 }) note?: string | null;
}
export class EndRuleDto {
  @Text({ min: 3, max: 300 }) reason: string;
}

export class DoorEventQueryDto extends ListQueryDto {
  @Id({ optional: true }) doorId?: string | null;
  @Id({ optional: true }) employeeId?: string | null;
  @Choice({ GRANTED: 'GRANTED', REFUSED: 'REFUSED', DOOR: 'DOOR' }, { optional: true }) kind?: 'GRANTED' | 'REFUSED' | 'DOOR' | null;
  @Day({ optional: true }) from?: string | null;
  @Day({ optional: true }) to?: string | null;
}
