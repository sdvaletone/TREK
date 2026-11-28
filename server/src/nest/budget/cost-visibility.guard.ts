import type { User } from '../../types';
import { areCostsHiddenFrom } from './cost-visibility';
import { CanActivate, ExecutionContext, HttpException, Injectable } from '@nestjs/common';
import type { Request } from 'express';

/**
 * Refuses the Costs routes to a member the trip's owner has hidden costs from.
 *
 * Runs after JwtAuthGuard and TripAccessGuard, so the user is known and has access to the
 * trip; this only narrows it. The message is the same 403 a missing `budget_edit` gives, so a
 * hidden member learns nothing beyond "no permission".
 */
@Injectable()
export class CostVisibilityGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request & { user?: User }>();
    const tripId = (request.params as Record<string, string>)?.tripId;
    if (areCostsHiddenFrom(tripId, request.user?.id)) {
      throw new HttpException({ error: 'No permission' }, 403);
    }
    return true;
  }
}
