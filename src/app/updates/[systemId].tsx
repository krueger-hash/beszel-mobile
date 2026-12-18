import { useLocalSearchParams } from 'expo-router';

import { UpdatesScreen } from '@/features/updates';

export default function UpdatesRoute() {
  const { systemId } = useLocalSearchParams<{ systemId: string }>();
  return <UpdatesScreen systemId={systemId ?? ''} />;
}
