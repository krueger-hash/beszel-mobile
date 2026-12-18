import { router } from 'expo-router';

import { SystemsScreen } from '@/features/systems/systems-screen';

const openSystem = (id: string) => router.push({ pathname: '/system/[id]', params: { id } });
const addHub = () => router.push('/sign-in');
const signInAgain = (hubId: string) =>
  router.push({ pathname: '/sign-in', params: { hub: hubId } });

export default function SystemsRoute() {
  return <SystemsScreen onOpenSystem={openSystem} onAddHub={addHub} onSignInAgain={signInAgain} />;
}
