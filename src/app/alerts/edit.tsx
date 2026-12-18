import { useLocalSearchParams } from 'expo-router';

import { AlertEditorScreen, AlertKindsScreen } from '@/features/alerts';
import { alertKindSpec } from '@/hub';

/** `/alerts/edit` lists the kinds; `?kind=CPU&system=<id>` edits one kind. */
export default function EditAlertRoute() {
  const { kind, system } = useLocalSearchParams<{ kind?: string; system?: string }>();
  const spec = kind ? alertKindSpec(kind) : null;
  if (!spec) return <AlertKindsScreen />;
  return <AlertEditorScreen key={spec.kind} kind={spec.kind} systemId={system || undefined} />;
}
