import { DEFAULT_POSITION, validateFen } from 'chess.js';
import { ApiError, type InvitationTerms } from './api/client';

export function validInvitation(terms: InvitationTerms, playerId: string): boolean {
  return !!terms && Object.keys(terms).length === 8 &&
    [terms.gameId, terms.whitePlayerId, terms.blackPlayerId, terms.ratingPool].every(
      value => typeof value === 'string' && value.trim().length > 0
    ) &&
    terms.whitePlayerId !== playerId && terms.blackPlayerId === playerId &&
    (terms.mode === 'casual' || (terms.mode === 'rated' && terms.initialFen === DEFAULT_POSITION)) &&
    typeof terms.initialFen === 'string' && validateFen(terms.initialFen).ok &&
    Number.isSafeInteger(terms.initialClockMs) && terms.initialClockMs > 0 && terms.initialClockMs <= 10_800_000 &&
    Number.isSafeInteger(terms.incrementMs) && terms.incrementMs >= 0 && terms.incrementMs <= 60_000;
}

export function invitationError(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'invitation_expired': return 'This invitation has expired.';
      case 'invitation_already_accepted': return 'This invitation has already been accepted.';
      case 'consent_required': return 'The terms may have changed. Reopen the link to review them again.';
      case 'already_playing': return 'You are already playing a game.';
      case 'unauthorized': return 'Sign in again and reopen the invitation link.';
    }
  }
  return 'Unable to verify this invitation. Ask the host for a new link.';
}
