import { router, type Href } from 'expo-router';

import { SystemsScreen } from '@/features/systems/systems-screen';

/** The detail route's typed href, once typed routes know `src/app/system/[id].tsx`. */
type SystemRoute = Extract<Href, { pathname: '/system/[id]' }>;
/**
 * Until the detail screen exists on this branch, typed routes do not know the route and
 * `SystemRoute` is `never`; the href is then only a plain object. Once it exists, `satisfies`
 * checks the pathname and params against the real route, so a rename breaks the build.
 */
type CheckedSystemHref = [SystemRoute] extends [never]
  ? { pathname: '/system/[id]'; params: { id: string } }
  : SystemRoute;

const openSystem = (id: string) => {
  const href = { pathname: '/system/[id]', params: { id } } satisfies CheckedSystemHref;
  // The check is `satisfies` above; this cast only bridges the time before the route exists.
  router.push(href as unknown as Href);
};
const addHub = () => router.push('/sign-in');
const signInAgain = (hubId: string) =>
  router.push({ pathname: '/sign-in', params: { hub: hubId } });

export default function SystemsRoute() {
  return <SystemsScreen onOpenSystem={openSystem} onAddHub={addHub} onSignInAgain={signInAgain} />;
}
