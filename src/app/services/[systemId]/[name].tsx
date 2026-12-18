import { useLocalSearchParams } from 'expo-router';

import { ServiceDetail } from '@/features/services';

export default function ServiceRoute() {
  const { systemId, name } = useLocalSearchParams<{ systemId: string; name: string }>();
  return <ServiceDetail systemId={systemId ?? ''} name={name ?? ''} />;
}
