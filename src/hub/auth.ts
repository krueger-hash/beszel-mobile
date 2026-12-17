/** Password sign-in with the emailed one-time code as an optional second step. */
import { isSupportedVersion } from './address';
import type { UserRecord } from './records';
import type { Transport, TransportResponse } from './transport';
import type { CodeChallenge, ResendCodeResult, SignInProblem } from './types';

const USERS = '/api/collections/users';

export type AuthOutcome =
  | { status: 'signedIn'; token: string; user: UserRecord; version: string | null }
  | { status: 'codeRequired'; challenge: CodeChallenge }
  | { status: 'failed'; problem: SignInProblem; version?: string };

function mfaIdOf(data: unknown): string | null {
  const body = data as { mfaId?: unknown; data?: { mfaId?: unknown } } | null;
  const id = body?.mfaId ?? body?.data?.mfaId;
  return typeof id === 'string' && id !== '' ? id : null;
}

function authData(res: TransportResponse): { token: string; user: UserRecord } | null {
  if (res.kind !== 'response' || res.status !== 200) return null;
  const data = res.data as { token?: unknown; record?: unknown } | null;
  const record = data?.record as UserRecord | undefined;
  if (typeof data?.token !== 'string' || typeof record?.id !== 'string') return null;
  return { token: data.token, user: record };
}

/** Common failures of any sign-in request. */
function failureOf(res: TransportResponse, wrong: SignInProblem): SignInProblem {
  if (res.kind !== 'response') return 'unreachable';
  if (res.status === 429) return 'rateLimited';
  if (res.status === 404) return 'notBeszel';
  if (res.status === 400 || res.status === 401 || res.status === 403) return wrong;
  return 'unexpected';
}

/** Checks the version once signed in; `/api/beszel/info` needs auth. */
async function finish(
  transport: Transport,
  url: string,
  token: string,
  user: UserRecord,
): Promise<AuthOutcome> {
  const res = await transport.send({ baseUrl: url, path: '/api/beszel/info', token });
  if (res.kind !== 'response') return { status: 'failed', problem: 'unreachable' };
  if (res.status === 404) return { status: 'failed', problem: 'notBeszel' };
  const v = (res.data as { v?: unknown } | null)?.v;
  const version = res.status === 200 && typeof v === 'string' ? v : null;
  // Hubs before 0.21 may lack the route or the field; either way they are too old to tell.
  if (version === null || !isSupportedVersion(version)) {
    return { status: 'failed', problem: 'tooOld', ...(version ? { version } : {}) };
  }
  return { status: 'signedIn', token, user, version };
}

async function requestCode(
  transport: Transport,
  url: string,
  email: string,
): Promise<{ ok: true; otpId: string } | { ok: false; problem: SignInProblem }> {
  const res = await transport.send({
    baseUrl: url,
    path: `${USERS}/request-otp`,
    method: 'POST',
    body: { email },
  });
  const otpId = res.kind === 'response' ? (res.data as { otpId?: unknown } | null)?.otpId : null;
  if (res.kind === 'response' && res.status === 200 && typeof otpId === 'string') {
    return { ok: true, otpId };
  }
  return { ok: false, problem: failureOf(res, 'unexpected') };
}

export async function signInWithPassword(
  transport: Transport,
  url: string,
  email: string,
  password: string,
): Promise<AuthOutcome> {
  const res = await transport.send({
    baseUrl: url,
    path: `${USERS}/auth-with-password`,
    method: 'POST',
    body: { identity: email, password },
  });
  const ok = authData(res);
  if (ok) return finish(transport, url, ok.token, ok.user);

  const mfaId = res.kind === 'response' && res.status === 401 ? mfaIdOf(res.data) : null;
  if (mfaId) {
    const code = await requestCode(transport, url, email);
    if (!code.ok) return { status: 'failed', problem: code.problem };
    return { status: 'codeRequired', challenge: { url, email, mfaId, otpId: code.otpId } };
  }
  return { status: 'failed', problem: failureOf(res, 'wrongPassword') };
}

export async function signInWithCode(
  transport: Transport,
  challenge: CodeChallenge,
  code: string,
): Promise<AuthOutcome> {
  const res = await transport.send({
    baseUrl: challenge.url,
    path: `${USERS}/auth-with-otp`,
    method: 'POST',
    body: { otpId: challenge.otpId, password: code.trim(), mfaId: challenge.mfaId },
  });
  const ok = authData(res);
  if (ok) return finish(transport, challenge.url, ok.token, ok.user);
  return { status: 'failed', problem: failureOf(res, 'wrongCode') };
}

export async function resendCode(
  transport: Transport,
  challenge: CodeChallenge,
): Promise<ResendCodeResult> {
  const code = await requestCode(transport, challenge.url, challenge.email);
  if (code.ok) return { ok: true, challenge: { ...challenge, otpId: code.otpId } };
  const problem = code.problem;
  return {
    ok: false,
    problem: problem === 'rateLimited' || problem === 'unreachable' ? problem : 'unexpected',
  };
}
