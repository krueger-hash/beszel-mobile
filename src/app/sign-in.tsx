import { Redirect, router, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { useState } from 'react';

import { SignInScreen } from '@/features/sign-in/sign-in-screen';
import { hub } from '@/hub';

/** `/sign-in` adds a hub; `/sign-in?hub=<id>` signs in again to a saved one. */
export default function SignInRoute() {
  const { hub: hubId } = useLocalSearchParams<{ hub?: string }>();
  const hubs = hub.useSavedHubs();
  // A snapshot: the hub may change or go away while signing in (another user replaces it).
  const [again] = useState(() => (hubId ? (hubs.find((h) => h.id === hubId) ?? null) : null));
  // While a password or code is with the hub, gestures and back cannot leave the screen.
  const [signingIn, setSigningIn] = useState(false);
  const allowLeave = usePreventRemove(signingIn);
  const [finished, setFinished] = useState(false);
  const leave = () => {
    setSigningIn(false);
    allowLeave();
    if (router.canGoBack()) router.back();
    // First run: the systems tab opens once the new hub has lifted its guard.
    else setFinished(true);
  };
  if (finished && hubs.length > 0) return <Redirect href="/" />;
  return (
    <SignInScreen
      again={again}
      onDone={leave}
      onCancel={hubs.length > 0 ? leave : undefined}
      onSigningInChange={setSigningIn}
    />
  );
}
