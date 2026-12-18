import { useLocalSearchParams } from 'expo-router';

import { ContainerDetail } from '@/features/containers';

export default function ContainerRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ContainerDetail id={id ?? ''} />;
}
