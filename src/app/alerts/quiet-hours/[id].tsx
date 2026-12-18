import { useLocalSearchParams } from 'expo-router';

import { QuietHoursEditorScreen } from '@/features/alerts';

/** `/alerts/quiet-hours/new` creates; any other id edits that window. */
export default function QuietHoursRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <QuietHoursEditorScreen key={id} id={id === 'new' ? null : id} />;
}
