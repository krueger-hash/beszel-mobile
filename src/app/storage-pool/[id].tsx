import { useIsFocused, useLocalSearchParams } from 'expo-router';

import { PoolDetail } from '@/features/storage-health';

export default function StoragePoolRoute() {
  const { id, system } = useLocalSearchParams<{ id: string; system: string }>();
  return <PoolDetail poolId={id ?? ''} systemId={system ?? ''} active={useIsFocused()} />;
}
