import { useJunoStore } from './junoStore';

interface SpaceStoreShim {
  spaceChannelIndex: Map<string, { id: string; spaceId: string; type: 'voice' }>;
  spaces: Array<{ id: string; name: string }>;
}

export function useSpaceStore<T>(selector: (state: SpaceStoreShim) => T): T {
  const ctx = useJunoStore(s => s.context);
  const map = new Map<string, { id: string; spaceId: string; type: 'voice' }>();
  if (ctx?.channelId && ctx?.spaceId) {
    map.set(ctx.channelId, { id: ctx.channelId, spaceId: ctx.spaceId, type: 'voice' });
  }
  return selector({ spaceChannelIndex: map, spaces: [] });
}
