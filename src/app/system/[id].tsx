import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';

import { SystemDetailScreen } from '@/features/system-detail/system-detail-screen';

export default function SystemRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const focused = useIsFocused();
  const back = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, []);
  return <SystemDetailScreen systemId={id ?? ''} active={focused} onBack={back} />;
}
