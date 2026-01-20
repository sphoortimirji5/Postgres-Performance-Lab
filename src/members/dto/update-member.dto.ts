import { PartialType, OmitType } from '@nestjs/mapped-types';
import { CreateMemberDto } from './create-member.dto';

export class UpdateMemberDto extends PartialType(
    OmitType(CreateMemberDto, ['eligibilityId', 'dateOfBirth'] as const),
) { }
