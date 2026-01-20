import {
    IsString,
    IsOptional,
    IsDateString,
    MinLength,
    MaxLength,
    IsIn,
} from 'class-validator';

export class CreateMemberDto {
    @IsString()
    @MinLength(1)
    @MaxLength(50)
    eligibilityId: string;

    @IsString()
    @MinLength(1)
    @MaxLength(100)
    firstName: string;

    @IsString()
    @MinLength(1)
    @MaxLength(100)
    lastName: string;

    @IsDateString()
    dateOfBirth: string;

    @IsOptional()
    @IsString()
    @IsIn(['male', 'female', 'other'])
    gender?: string;

    @IsOptional()
    @IsString()
    @MaxLength(10)
    zipCode?: string;

    @IsOptional()
    @IsString()
    @IsIn(['pending', 'active', 'terminated'])
    enrollmentStatus?: string;

    @IsOptional()
    @IsDateString()
    enrollmentStartDate?: string;

    @IsOptional()
    @IsDateString()
    enrollmentEndDate?: string;

    @IsOptional()
    @IsString()
    @MaxLength(20)
    planCode?: string;
}
