import { useJunoStore } from './junoStore';

interface AuthStoreShim {
  user: { id: string; username: string; displayName: string | null; avatar: string | null } | null;
}

export function useAuthStore<T>(selector: (state: AuthStoreShim) => T): T {
  const ctx = useJunoStore(s => s.context);
  return selector({
    user: ctx
      ? { id: ctx.userId, username: ctx.username, displayName: ctx.displayName ?? null, avatar: ctx.avatarUrl ?? null }
      : null,
  });
}
