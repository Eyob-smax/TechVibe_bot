import {
  Controller,
  DefaultValuePipe,
  Delete,
  Get,
  ParseIntPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { PostsService } from './posts.service.js';
import { AdminKeyGuard } from '../common/admin-key.guard.js';

@Controller('posts')
export class PostsController {
  constructor(private readonly postsService: PostsService) {}

  @Get()
  getPosts(
    @Query('max', new DefaultValuePipe(10), ParseIntPipe) max: number,
    @Query('topic') topic?: string,
  ) {
    return this.postsService.fetchPosts(topic, max);
  }

  @Delete()
  @UseGuards(AdminKeyGuard)
  deleteAllPosts() {
    return this.postsService.deleteAll();
  }
}
