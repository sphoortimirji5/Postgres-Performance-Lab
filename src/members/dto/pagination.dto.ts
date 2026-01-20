import { IsOptional, IsInt, Min, Max, IsString } from 'class-validator';
import { Type } from 'class-transformer';

export class PaginationQueryDto {
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(100)
    limit?: number = 50;

    @IsOptional()
    @IsString()
    cursor?: string;
}

export interface PaginatedResult<T> {
    data: T[];
    nextCursor: string | null;
    hasMore: boolean;
    total?: number;
}

export function encodeCursor(createdAt: Date, id: string): string {
    const payload = `${createdAt.toISOString()}|${id}`;
    return Buffer.from(payload).toString('base64');
}

export function decodeCursor(cursor: string): { createdAt: Date; id: string } | null {
    try {
        const decoded = Buffer.from(cursor, 'base64').toString('utf-8');
        const [isoDate, id] = decoded.split('|');
        return {
            createdAt: new Date(isoDate),
            id,
        };
    } catch {
        return null;
    }
}
