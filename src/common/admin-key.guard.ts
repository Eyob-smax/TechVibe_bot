import { createHash, timingSafeEqual } from 'node:crypto';
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * Requires the `x-admin-key` header to match ADMIN_API_KEY.
 *
 * With no key configured nobody gets in: forgetting the setting must not
 * reopen the routes that delete posts or show people's messages.
 */
@Injectable()
export class AdminKeyGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const expected = this.config.get<string>('ADMIN_API_KEY')?.trim();
    const given = context
      .switchToHttp()
      .getRequest<Request>()
      .header('x-admin-key');
    if (expected && given && timingSafeEqual(digest(given), digest(expected))) {
      return true;
    }
    throw new UnauthorizedException('A valid x-admin-key header is required');
  }
}
