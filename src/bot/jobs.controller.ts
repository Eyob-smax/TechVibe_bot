import {
  Body,
  Controller,
  DefaultValuePipe,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AdminKeyGuard } from '../common/admin-key.guard.js';
import { CloseJobDto, CreateJobDto } from './dto/jobs.dto.js';
import { JobsService } from './jobs.service.js';

@Controller('jobs')
export class JobsController {
  constructor(private readonly jobs: JobsService) {}

  @Get()
  list(
    @Query('status') status?: string,
    @Query('kind') kind?: string,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit = 20,
  ) {
    const safeStatus = status === 'closed' ? 'closed' : 'open';
    const safeKind =
      kind === 'hiring' || kind === 'external' ? kind : undefined;
    return this.jobs.listJobsApi(safeStatus, limit, safeKind);
  }

  @Get(':id')
  getOne(@Param('id', ParseIntPipe) id: number) {
    return this.jobs.getJobApi(id);
  }

  @Post()
  @UseGuards(AdminKeyGuard)
  create(@Body() dto: CreateJobDto) {
    return this.jobs.createJobApi(dto);
  }

  @Patch(':id/close')
  @UseGuards(AdminKeyGuard)
  close(@Param('id', ParseIntPipe) id: number, @Body() dto: CloseJobDto) {
    return this.jobs.closeJobApi(id, dto.channelAction ?? 'keep');
  }

  @Delete(':id')
  @UseGuards(AdminKeyGuard)
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.jobs.deleteJobApi(id);
  }
}
