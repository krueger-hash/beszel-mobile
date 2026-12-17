import type { Transport } from './transport';
import type { AddressCheck } from './types';

export const MINIMUM_HUB_VERSION = '0.21.0';

/**
 * Turns what a person typed into candidate hub addresses, most secure first.
 * Without a scheme, https is tried before http.
 */
export function addressCandidates(input: string): string[] | null {
  let text = input.trim();
  if (text === '' || /\s/.test(text)) return null;
  const schemeMatch = /^([a-z][a-z0-9+.-]*):\/\//i.exec(text);
  let schemes: string[];
  if (schemeMatch) {
    const scheme = schemeMatch[1]!.toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') return null;
    schemes = [scheme];
    text = text.slice(schemeMatch[0].length);
  } else {
    schemes = ['https', 'http'];
  }
  // Drop query and fragment, keep a base path such as /beszel.
  text = text.replace(/[?#].*$/, '');
  const slash = text.indexOf('/');
  const authority = slash === -1 ? text : text.slice(0, slash);
  let path = slash === -1 ? '' : text.slice(slash);
  path = path.replace(/\/+$/, '').replace(/\/{2,}/g, '/');
  if (!isValidAuthority(authority)) return null;
  const host = authority.toLowerCase();
  return schemes.map((scheme) => `${scheme}://${host}${path}`);
}

function isValidAuthority(authority: string): boolean {
  if (authority === '' || authority.includes('@')) return false;
  const match = /^(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::(\d{1,5}))?$/i.exec(authority);
  if (!match) return false;
  const host = match[1]!;
  if (!host.startsWith('[') && (host.startsWith('.') || host.endsWith('.') || host.includes('..')))
    return false;
  const port = match[2];
  return port === undefined || (Number(port) > 0 && Number(port) < 65536);
}

/** Short display name for a hub address: host and base path. */
export function labelFor(url: string): string {
  return url.replace(/^https?:\/\//, '');
}

/** Compares dotted versions such as `0.21.2`; pre-release suffixes are ignored. */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) =>
    v
      .replace(/^v/, '')
      .split(/[-+]/)[0]!
      .split('.')
      .map((part) => Number.parseInt(part, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff < 0 ? -1 : 1;
  }
  return 0;
}

export function isSupportedVersion(version: string): boolean {
  return compareVersions(version, MINIMUM_HUB_VERSION) >= 0;
}

/** The web dashboard page carries the hub version in `globalThis.BESZEL`. */
export function versionFromPage(html: string): string | null {
  const match = /"HUB_VERSION"\s*:\s*"([^"]+)"/.exec(html);
  return match ? match[1]! : null;
}

type Probe = { kind: 'beszel' } | { kind: 'other' } | { kind: 'network' };

async function probe(transport: Transport, baseUrl: string): Promise<Probe> {
  const res = await transport.send({ baseUrl, path: '/api/beszel/first-run' });
  if (res.kind !== 'response') return { kind: 'network' };
  const data = res.data as { firstRun?: unknown } | null;
  if (res.status === 200 && data !== null && typeof data?.firstRun === 'boolean') {
    return { kind: 'beszel' };
  }
  return { kind: 'other' };
}

/** Reads the hub version before sign-in, or null if the hub does not show it. */
export async function readPublicVersion(
  transport: Transport,
  baseUrl: string,
): Promise<string | null> {
  const res = await transport.send({ baseUrl, path: '/' });
  if (res.kind !== 'response' || res.status !== 200) return null;
  return versionFromPage(res.text);
}

export async function checkAddress(transport: Transport, input: string): Promise<AddressCheck> {
  const candidates = addressCandidates(input);
  if (!candidates) return { ok: false, problem: 'invalid' };

  let notBeszelUrl: string | null = null;
  for (const url of candidates) {
    const result = await probe(transport, url);
    if (result.kind === 'network') continue;
    if (result.kind === 'other') {
      notBeszelUrl ??= url;
      continue;
    }
    const version = await readPublicVersion(transport, url);
    if (version !== null && !isSupportedVersion(version)) {
      return { ok: false, problem: 'tooOld', url, version };
    }
    return { ok: true, url, insecure: url.startsWith('http:'), version };
  }
  if (notBeszelUrl !== null) return { ok: false, problem: 'notBeszel', url: notBeszelUrl };
  return { ok: false, problem: 'unreachable' };
}
