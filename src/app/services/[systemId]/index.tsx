import { useLocalSearchParams } from 'expo-router';

import { ServicesScreen } from '@/features/services';

export default function ServicesRoute() {
  const { systemId } = useLocalSearchParams<{ systemId: string }>();
  return <ServicesScreen systemId={systemId ?? ''} />;
}
