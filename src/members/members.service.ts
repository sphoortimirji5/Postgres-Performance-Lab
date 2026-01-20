import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { CreateMemberDto } from './dto/create-member.dto';
import { UpdateMemberDto } from './dto/update-member.dto';
import {
    PaginationQueryDto,
    PaginatedResult,
    encodeCursor,
    decodeCursor,
} from './dto/pagination.dto';
import { Member } from './interfaces/member.interface';

@Injectable()
export class MembersService {
    constructor(private readonly db: DatabaseService) { }

    async create(dto: CreateMemberDto): Promise<Member> {
        const result = await this.db.query<Member>(
            `INSERT INTO members (
        eligibility_id, first_name, last_name, date_of_birth,
        gender, zip_code, enrollment_status, enrollment_start_date,
        enrollment_end_date, plan_code
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING *`,
            [
                dto.eligibilityId,
                dto.firstName,
                dto.lastName,
                dto.dateOfBirth,
                dto.gender,
                dto.zipCode,
                dto.enrollmentStatus || 'pending',
                dto.enrollmentStartDate,
                dto.enrollmentEndDate,
                dto.planCode,
            ],
        );

        return result.rows[0];
    }

    /**
     * Cursor-based pagination for efficient querying of large datasets.
     * Uses keyset pagination on (created_at, id) for O(1) performance.
     */
    async findPaginated(query: PaginationQueryDto): Promise<PaginatedResult<Member>> {
        const limit = query.limit || 50;
        const fetchLimit = limit + 1; // Fetch one extra to determine hasMore

        let sql: string;
        let params: any[];

        if (query.cursor) {
            const decoded = decodeCursor(query.cursor);
            if (!decoded) {
                throw new Error('Invalid cursor');
            }

            // Keyset pagination: WHERE (created_at, id) < (cursor_created_at, cursor_id)
            sql = `
        SELECT * FROM members 
        WHERE (created_at, id) < ($1, $2)
        ORDER BY created_at DESC, id DESC
        LIMIT $3
      `;
            params = [decoded.createdAt, decoded.id, fetchLimit];
        } else {
            sql = `
        SELECT * FROM members 
        ORDER BY created_at DESC, id DESC
        LIMIT $1
      `;
            params = [fetchLimit];
        }

        const result = await this.db.query<Member>(sql, params);
        const rows = result.rows;

        const hasMore = rows.length > limit;
        const data = hasMore ? rows.slice(0, limit) : rows;

        let nextCursor: string | null = null;
        if (hasMore && data.length > 0) {
            const lastItem = data[data.length - 1];
            nextCursor = encodeCursor(lastItem.created_at, lastItem.id);
        }

        return {
            data,
            nextCursor,
            hasMore,
        };
    }

    /**
     * @deprecated Use findPaginated for large datasets
     */
    async findAll(): Promise<Member[]> {
        const result = await this.db.query<Member>(
            'SELECT * FROM members ORDER BY created_at DESC LIMIT 1000',
        );
        return result.rows;
    }

    async findByEligibilityId(eligibilityId: string): Promise<Member> {
        const result = await this.db.query<Member>(
            'SELECT * FROM members WHERE eligibility_id = $1',
            [eligibilityId],
        );

        if (result.rows.length === 0) {
            throw new NotFoundException(`Member with eligibility ID ${eligibilityId} not found`);
        }

        return result.rows[0];
    }

    async findById(id: string): Promise<Member> {
        const result = await this.db.query<Member>(
            'SELECT * FROM members WHERE id = $1',
            [id],
        );

        if (result.rows.length === 0) {
            throw new NotFoundException(`Member with ID ${id} not found`);
        }

        return result.rows[0];
    }

    async update(id: string, dto: UpdateMemberDto): Promise<Member> {
        await this.findById(id);

        const result = await this.db.query<Member>(
            `UPDATE members SET
        first_name = COALESCE($1, first_name),
        last_name = COALESCE($2, last_name),
        gender = COALESCE($3, gender),
        zip_code = COALESCE($4, zip_code),
        enrollment_status = COALESCE($5, enrollment_status),
        enrollment_start_date = COALESCE($6, enrollment_start_date),
        enrollment_end_date = COALESCE($7, enrollment_end_date),
        plan_code = COALESCE($8, plan_code),
        updated_at = NOW()
      WHERE id = $9
      RETURNING *`,
            [
                dto.firstName,
                dto.lastName,
                dto.gender,
                dto.zipCode,
                dto.enrollmentStatus,
                dto.enrollmentStartDate,
                dto.enrollmentEndDate,
                dto.planCode,
                id,
            ],
        );

        return result.rows[0];
    }

    async delete(id: string): Promise<void> {
        await this.findById(id);
        await this.db.query('DELETE FROM members WHERE id = $1', [id]);
    }

    async count(): Promise<number> {
        const result = await this.db.query<{ count: string }>('SELECT COUNT(*) FROM members');
        return parseInt(result.rows[0].count, 10);
    }

    /**
     * N+1 PREVENTION PATTERN
     * 
     * Fetches members with their primary location in a SINGLE query.
     * This avoids the N+1 problem where you'd otherwise:
     * 1. Query members (1 query)
     * 2. For each member, query their location (N queries)
     * 
     * Result: 1 query instead of N+1 queries
     */
    async findWithLocations(limit: number = 50): Promise<any[]> {
        const result = await this.db.query(`
            SELECT 
                m.id,
                m.eligibility_id,
                m.first_name,
                m.last_name,
                m.enrollment_status,
                m.created_at,
                -- Location fields (from JOIN)
                l.id as location_id,
                l.address_type,
                l.address_line1,
                l.city,
                l.state,
                l.postal_code
            FROM members m
            LEFT JOIN member_locations l ON l.member_id = m.id AND l.is_primary = true
            ORDER BY m.created_at DESC
            LIMIT $1
        `, [limit]);

        return result.rows;
    }

    /**
     * BAD PATTERN - DO NOT USE
     * This demonstrates the N+1 problem (commented out to prevent accidental use)
     * 
     * async findWithLocationsN1Problem() {
     *     const members = await this.findAll(); // 1 query
     *     for (const member of members) {
     *         // N queries - one per member!
     *         const location = await this.db.query(
     *             'SELECT * FROM member_locations WHERE member_id = $1',
     *             [member.id]
     *         );
     *         member.location = location.rows[0];
     *     }
     *     return members;
     * }
     */
}
