import { useLocalSearchParams } from 'expo-router';

import { MonitorDetail } from '@/features/monitors';

export default function MonitorRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <MonitorDetail id={id ?? ''} />;
}
