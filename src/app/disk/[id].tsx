import { useIsFocused, useLocalSearchParams } from 'expo-router';

import { DiskDetail } from '@/features/storage-health';

export default function DiskRoute() {
  const { id, system } = useLocalSearchParams<{ id: string; system: string }>();
  return <DiskDetail diskId={id ?? ''} systemId={system ?? ''} active={useIsFocused()} />;
}
