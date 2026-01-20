import {
    Controller,
    Get,
    Post,
    Put,
    Delete,
    Body,
    Param,
    Query,
    HttpCode,
    HttpStatus,
} from '@nestjs/common';
import { MembersService } from './members.service';
import { CreateMemberDto } from './dto/create-member.dto';
import { UpdateMemberDto } from './dto/update-member.dto';
import { PaginationQueryDto } from './dto/pagination.dto';

@Controller('members')
export class MembersController {
    constructor(private readonly membersService: MembersService) { }

    @Post()
    @HttpCode(HttpStatus.CREATED)
    create(@Body() dto: CreateMemberDto) {
        return this.membersService.create(dto);
    }

    /**
     * Paginated list endpoint - use cursor for efficient pagination
     * Example: GET /members?limit=50&cursor=<base64_cursor>
     */
    @Get()
    findPaginated(@Query() query: PaginationQueryDto) {
        return this.membersService.findPaginated(query);
    }

    @Get('count')
    count() {
        return this.membersService.count();
    }

    /**
     * N+1 Prevention Demo - Fetches members with their primary location
     * using a single LEFT JOIN query instead of N+1 queries.
     */
    @Get('with-locations')
    findWithLocations(@Query('limit') limit?: number) {
        return this.membersService.findWithLocations(limit || 50);
    }

    @Get(':id')
    findById(@Param('id') id: string) {
        return this.membersService.findById(id);
    }

    @Get('eligibility/:eligibilityId')
    findByEligibilityId(@Param('eligibilityId') eligibilityId: string) {
        return this.membersService.findByEligibilityId(eligibilityId);
    }

    @Put(':id')
    update(@Param('id') id: string, @Body() dto: UpdateMemberDto) {
        return this.membersService.update(id, dto);
    }

    @Delete(':id')
    @HttpCode(HttpStatus.NO_CONTENT)
    delete(@Param('id') id: string) {
        return this.membersService.delete(id);
    }
}
