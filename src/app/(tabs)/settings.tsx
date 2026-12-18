import { router } from 'expo-router';

import { SettingsScreen } from '@/features/settings/settings-screen';

const addHub = () => router.push('/sign-in');
const signInAgain = (hubId: string) =>
  router.push({ pathname: '/sign-in', params: { hub: hubId } });

export default function SettingsRoute() {
  return <SettingsScreen addHub={addHub} signInAgain={signInAgain} />;
}
