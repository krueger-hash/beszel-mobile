/** Every word of adding a hub and signing in, in one place for translation. */
import type { AddressProblem, SignInProblem } from '@/hub';

export const text = {
  addTitle: 'Add a hub',
  againTitle: 'Sign in again',
  back: 'Back',
  firstRunIntro: 'Connect to the Beszel hub you already run to see your systems.',

  addressLabel: 'Hub address',
  addressPlaceholder: 'beszel.example.com',
  addressHint: 'The address you open the Beszel web dashboard at.',
  checkAddress: 'Continue',
  checking: 'Checking…',

  insecureTitle: 'This hub does not use https',
  insecureMessage: (url: string) =>
    `${url} uses plain http. Your password and everything the hub sends will travel unencrypted, so anyone on the same network can read them. Use https if your hub offers it.`,
  continueInsecure: 'Continue with http',
  changeAddress: 'Change address',

  hubLine: (url: string) => `Hub: ${url}`,
  insecureNote: 'Plain http: not encrypted.',
  emailLabel: 'Email',
  passwordLabel: 'Password',
  signIn: 'Sign in',
  signingIn: 'Signing in…',

  codeTitle: 'Enter the code',
  codeMessage: (email: string) => `This hub sent a one-time code to ${email}.`,
  codeLabel: 'One-time code',
  submitCode: 'Sign in',
  resendCode: 'Send a new code',
  resending: 'Sending…',
  codeResent: 'A new code is on its way.',
} as const;

const tooOld = (version?: string) =>
  version
    ? `This hub runs Beszel ${version}. Update it to 0.21 or newer to use this app.`
    : 'This hub runs an older Beszel. Update it to 0.21 or newer to use this app.';

/** Plain words for every way checking an address can fail. */
export function addressProblemText(problem: AddressProblem, version?: string): string {
  switch (problem) {
    case 'invalid':
      return "That isn't a web address. Try something like beszel.example.com.";
    case 'unreachable':
      return "Can't reach this hub. Check the address or your connection.";
    case 'notBeszel':
      return "There's no Beszel hub at this address. Check it and try again.";
    case 'tooOld':
      return tooOld(version);
  }
}

/** Plain words for every way signing in can fail. */
export function signInProblemText(problem: SignInProblem, version?: string): string {
  switch (problem) {
    case 'invalidAddress':
      return addressProblemText('invalid');
    case 'insecure':
      return 'This hub uses plain http. Confirm that you want to continue without encryption.';
    case 'wrongPassword':
      return 'Wrong email or password.';
    case 'wrongCode':
      return "That code didn't work. Check it, or send a new one.";
    case 'rateLimited':
      return 'Too many attempts. Wait a minute, then try again.';
    case 'unreachable':
      return addressProblemText('unreachable');
    case 'notBeszel':
      return addressProblemText('notBeszel');
    case 'tooOld':
      return tooOld(version);
    case 'cancelled':
      return 'This hub was removed while signing in.';
    case 'unexpected':
      return 'Something went wrong. Try again.';
  }
}

export function resendProblemText(problem: 'rateLimited' | 'unreachable' | 'unexpected'): string {
  return signInProblemText(problem);
}
