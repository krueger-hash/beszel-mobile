import { router } from 'expo-router';

/** Opens one monitor's detail screen. */
export function openMonitor(id: string) {
  router.push({ pathname: '/monitor/[id]', params: { id } });
}

/** Opens the list of every monitor on the active hub. */
export function openAllMonitors() {
  router.push('/monitors');
}
