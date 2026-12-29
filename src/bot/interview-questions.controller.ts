import {
  Body,
  Controller,
  DefaultValuePipe,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AdminKeyGuard } from '../common/admin-key.guard.js';
import { CreateInterviewQuestionDto } from './dto/interview-questions.dto.js';
import { InterviewQuestionsService } from './interview-questions.service.js';

@Controller('interview-questions')
export class InterviewQuestionsController {
  constructor(private readonly questions: InterviewQuestionsService) {}

  @Get()
  list(@Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit = 20) {
    return this.questions.listQuestionsApi(limit);
  }

  @Post()
  @UseGuards(AdminKeyGuard)
  create(@Body() dto: CreateInterviewQuestionDto) {
    return this.questions.createQuestionApi(dto);
  }

  @Delete(':id')
  @UseGuards(AdminKeyGuard)
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.questions.deleteQuestionApi(id);
  }
}
