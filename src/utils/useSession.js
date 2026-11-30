import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getSession } from '../services/auth';
import { claimOrders } from '../services/api';

export const SESSION_KEY = ['session'];

// The current { user, session } or null. Cached app-wide; refreshed after
// sign-in/out and when the window regains focus (a session revoked on
// another device shows up as signed out).
export function useSession() {
  const query = useQuery({
    queryKey: SESSION_KEY,
    queryFn: getSession,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });
  return { ...query, user: query.data?.user ?? null };
}

// Cache updates shared by every flow that changes who is signed in.
export function useAuthTransitions() {
  const queryClient = useQueryClient();

  const afterSignIn = useCallback(async () => {
    // Guest orders placed from this browser now belong to the account.
    await claimOrders().catch(() => {});
    await queryClient.invalidateQueries({ queryKey: SESSION_KEY });
    queryClient.removeQueries({ queryKey: ['orders'] });
    queryClient.removeQueries({ queryKey: ['order'] });
  }, [queryClient]);

  const afterSignOut = useCallback(() => {
    queryClient.setQueryData(SESSION_KEY, null);
    queryClient.removeQueries({ queryKey: ['orders'] });
    queryClient.removeQueries({ queryKey: ['order'] });
    queryClient.removeQueries({ queryKey: ['sessions'] });
  }, [queryClient]);

  return { afterSignIn, afterSignOut };
}

// Only allow in-app redirects after sign-in (?next=/account), never an
// absolute URL to another site.
export const safeNext = (next) => (typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') ? next : '/');
