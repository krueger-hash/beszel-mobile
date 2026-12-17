/**
 * Opt-in: the emailed code step against a real hub with MFA_OTP=true and a Mailpit
 * mail catcher. Runs only when both addresses are set, for example:
 *
 *   MFA_HUB_URL=http://127.0.0.1:8091 MAILPIT_URL=http://127.0.0.1:8026 \
 *   MFA_EMAIL=mfa@example.com MFA_PASSWORD=mfa-password bun run test:hub
 *
 * The hub needs SMTP pointed at Mailpit (PocketBase settings, as a superuser, before
 * MFA_OTP is turned on).
 */
import { createHub } from '../hub';
import { productionTransport } from '../rn-transport';
import { FakeAppState, MemorySecrets, MemoryStorage } from '../testing/memory';

const HUB = process.env.MFA_HUB_URL;
const MAILPIT = process.env.MAILPIT_URL;
const EMAIL = process.env.MFA_EMAIL ?? 'mfa@example.com';
const PASSWORD = process.env.MFA_PASSWORD ?? 'mfa-password';

const run = HUB && MAILPIT ? it : it.skip;

async function latestCode(after: number): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const list = (await (await fetch(`${MAILPIT}/api/v1/messages`)).json()) as {
      messages: { ID: string; Created: string }[];
    };
    const message = list.messages.find((m) => Date.parse(m.Created) >= after - 1_000);
    if (message) {
      const body = (await (await fetch(`${MAILPIT}/api/v1/message/${message.ID}`)).json()) as {
        Text: string;
      };
      const code = /\b\d{6}\b/.exec(body.Text)?.[0];
      if (code) return code;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('No code arrived');
}

run('signs in with the emailed code', async () => {
  const hub = createHub({
    transport: productionTransport,
    storage: new MemoryStorage(),
    secrets: new MemorySecrets(),
    appState: new FakeAppState('background'),
    scheduleFrame: (callback) => {
      const timer = setTimeout(callback, 16);
      return () => clearTimeout(timer);
    },
    now: () => Date.now(),
    createId: () => 'mfa',
  });
  await fetch(`${MAILPIT}/api/v1/messages`, { method: 'DELETE' });

  const started = Date.now();
  const first = await hub.signIn({
    address: HUB!,
    email: EMAIL,
    password: PASSWORD,
    allowInsecure: true,
  });
  expect(first.status).toBe('codeRequired');
  if (first.status !== 'codeRequired') return;

  await expect(hub.submitCode(first.challenge, '000000')).resolves.toEqual({
    status: 'failed',
    problem: 'wrongCode',
  });
  const code = await latestCode(started);
  await expect(hub.submitCode(first.challenge, code)).resolves.toMatchObject({
    status: 'signedIn',
    hub: { email: EMAIL, signInRequired: false },
  });
});
