import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { BackHandler } from 'react-native';

import type {
  AddressCheck,
  AddressProblem,
  CodeChallenge,
  ResendCodeResult,
  SignInProblem,
  SignInResult,
} from '@/hub';
import { hubDouble, testSavedHub } from '@/hub/testing';

import { SignInScreen } from './sign-in-screen';
import { addressProblemText, signInProblemText } from './text';

jest.mock('@/hub', () => jest.requireActual('@/hub/testing').mockHubModule());
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

const challenge: CodeChallenge = {
  url: 'https://beszel.example.com',
  email: 'me@example.com',
  mfaId: 'mfa1',
  otpId: 'otp1',
};

const callsOf = (action: string) => hubDouble.calls.filter((c) => c.action === action);

async function enterAddress(address = 'beszel.example.com') {
  await fireEvent.changeText(screen.getByLabelText('Hub address'), address);
  await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
}

async function enterCredentials(password = 'hunter22') {
  await fireEvent.changeText(screen.getByLabelText('Email'), 'me@example.com');
  await fireEvent.changeText(screen.getByLabelText('Password'), password);
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
}

beforeEach(() => hubDouble.reset());
afterEach(() => jest.restoreAllMocks());

/** A promise the test settles, for an answer that arrives late. */
function later<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

/** Presses the phone's back button; true when the screen handled it. */
function captureBack() {
  const listeners: Parameters<typeof BackHandler.addEventListener>[1][] = [];
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_, listener) => {
    listeners.push(listener);
    return { remove: () => listeners.splice(listeners.indexOf(listener), 1) };
  });
  return async () => {
    let handled = false;
    await act(async () => {
      handled = !!listeners.at(-1)?.({ type: 'hardwareBackPress', timeStamp: Date.now() });
    });
    return handled;
  };
}

async function reachCode(props: Partial<Parameters<typeof SignInScreen>[0]> = {}) {
  hubDouble.answers.signIn = { status: 'codeRequired', challenge };
  await render(<SignInScreen onDone={jest.fn()} {...props} />);
  if (!props.again) await enterAddress();
  await enterCredentials();
}

describe('SignInScreen', () => {
  it('adds a hub with its address, email and password', async () => {
    const onDone = jest.fn();
    await render(<SignInScreen onDone={onDone} />);
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    await enterAddress();
    expect(callsOf('checkAddress')[0]?.args).toEqual(['beszel.example.com']);
    expect(screen.getByText('Hub: https://beszel.example.com')).toBeOnTheScreen();
    await enterCredentials();
    expect(callsOf('signIn')[0]?.args).toEqual([
      {
        address: 'https://beszel.example.com',
        email: 'me@example.com',
        password: 'hunter22',
        allowInsecure: false,
      },
    ]);
    expect(onDone).toHaveBeenCalled();
  });

  it('marks fields for password managers', async () => {
    await render(<SignInScreen onDone={jest.fn()} />);
    await enterAddress();
    expect(screen.getByLabelText('Email').props.autoComplete).toBe('email');
    const password = screen.getByLabelText('Password');
    expect(password.props.autoComplete).toBe('current-password');
    expect(password.props.secureTextEntry).toBe(true);
  });

  it('warns about plain http and continues only when asked', async () => {
    hubDouble.answers.checkAddress = {
      ok: true,
      url: 'http://10.0.0.5:8090',
      insecure: true,
      version: '0.21.2',
    };
    await render(<SignInScreen onDone={jest.fn()} />);
    await enterAddress('10.0.0.5:8090');
    expect(screen.getByText('This hub does not use https')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Password')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Continue with http' }));
    expect(screen.getByText('Plain http: not encrypted.')).toBeOnTheScreen();
    await enterCredentials();
    expect(callsOf('signIn')[0]?.args[0]).toMatchObject({
      address: 'http://10.0.0.5:8090',
      allowInsecure: true,
    });
  });

  it('goes back from the warning to change the address', async () => {
    hubDouble.answers.checkAddress = { ok: true, url: 'http://hub', insecure: true, version: null };
    await render(<SignInScreen onDone={jest.fn()} />);
    await enterAddress('hub');
    await fireEvent.press(screen.getByRole('button', { name: 'Change address' }));
    expect(screen.getByLabelText('Hub address').props.value).toBe('hub');
  });

  it('asks for the emailed code, resends it, and signs in with it', async () => {
    hubDouble.answers.signIn = { status: 'codeRequired', challenge };
    hubDouble.answers.submitCode = { status: 'failed', problem: 'wrongCode' };
    const fresh = { ...challenge, otpId: 'otp2' };
    hubDouble.answers.resendCode = { ok: true, challenge: fresh };
    const onDone = jest.fn();
    await render(<SignInScreen onDone={onDone} />);
    await enterAddress();
    await enterCredentials();
    expect(screen.getByText('This hub sent a one-time code to me@example.com.')).toBeOnTheScreen();
    expect(screen.getByLabelText('One-time code').props.autoComplete).toBe('one-time-code');

    await fireEvent.changeText(screen.getByLabelText('One-time code'), '000000');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByText(signInProblemText('wrongCode'))).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Send a new code' }));
    expect(callsOf('resendCode')[0]?.args).toEqual([challenge]);
    expect(screen.getByText('A new code is on its way.')).toBeOnTheScreen();

    hubDouble.answers.submitCode = { status: 'signedIn', hub: testSavedHub() };
    await fireEvent.changeText(screen.getByLabelText('One-time code'), ' 123456 ');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(callsOf('submitCode').at(-1)?.args).toEqual([fresh, '123456']);
    expect(onDone).toHaveBeenCalled();
  });

  it('says when a new code cannot be sent', async () => {
    hubDouble.answers.signIn = { status: 'codeRequired', challenge };
    hubDouble.answers.resendCode = { ok: false, problem: 'rateLimited' };
    await render(<SignInScreen onDone={jest.fn()} />);
    await enterAddress();
    await enterCredentials();
    await fireEvent.press(screen.getByRole('button', { name: 'Send a new code' }));
    expect(screen.getByText(signInProblemText('rateLimited'))).toBeOnTheScreen();
  });

  it.each<AddressProblem>(['invalid', 'unreachable', 'notBeszel', 'tooOld'])(
    'explains the address problem %s',
    async (problem) => {
      hubDouble.answers.checkAddress = { ok: false, problem, version: '0.18.0' };
      await render(<SignInScreen onDone={jest.fn()} />);
      await enterAddress();
      expect(screen.getByText(addressProblemText(problem, '0.18.0'))).toBeOnTheScreen();
    },
  );

  it.each<SignInProblem>([
    'invalidAddress',
    'wrongPassword',
    'wrongCode',
    'rateLimited',
    'unreachable',
    'notBeszel',
    'tooOld',
    'cancelled',
    'unexpected',
  ])('explains the sign-in problem %s', async (problem) => {
    hubDouble.answers.signIn = { status: 'failed', problem, version: '0.20.1' };
    const onDone = jest.fn();
    await render(<SignInScreen onDone={onDone} />);
    await enterAddress();
    await enterCredentials();
    expect(screen.getByText(signInProblemText(problem, '0.20.1'))).toBeOnTheScreen();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('names the version of a hub that is too old', () => {
    expect(signInProblemText('tooOld', '0.20.1')).toBe(
      'This hub runs Beszel 0.20.1. Update it to 0.21 or newer to use this app.',
    );
  });

  it('shows the http warning when the hub answers that the address is insecure', async () => {
    hubDouble.answers.signIn = { status: 'failed', problem: 'insecure', url: 'http://hub' };
    await render(<SignInScreen onDone={jest.fn()} />);
    await enterAddress();
    await enterCredentials();
    expect(screen.getByText('This hub does not use https')).toBeOnTheScreen();
  });

  describe('signing in again', () => {
    it('fills in the address and email and starts at the password', async () => {
      const saved = testSavedHub({ signInRequired: true });
      const onCancel = jest.fn();
      await render(<SignInScreen again={saved} onDone={jest.fn()} onCancel={onCancel} />);
      expect(screen.getByText('Sign in again')).toBeOnTheScreen();
      expect(screen.getByLabelText('Email').props.value).toBe('me@example.com');
      await fireEvent.changeText(screen.getByLabelText('Password'), 'pw');
      await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
      expect(callsOf('signIn')[0]?.args[0]).toMatchObject({
        address: 'https://beszel.example.com',
        email: 'me@example.com',
      });
      await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
      expect(onCancel).toHaveBeenCalled();
    });

    it('warns again about plain http', async () => {
      const saved = testSavedHub({ url: 'http://10.0.0.5', insecure: true });
      await render(<SignInScreen again={saved} onDone={jest.fn()} onCancel={jest.fn()} />);
      expect(screen.getByText('This hub does not use https')).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: 'Change address' })).toBeNull();
      await fireEvent.press(screen.getByRole('button', { name: 'Continue with http' }));
      expect(screen.getByLabelText('Email').props.value).toBe('me@example.com');
    });
  });

  describe('requests', () => {
    it('sends one sign-in for a double tap or a tap plus keyboard submit', async () => {
      const answer = later<SignInResult>();
      const signIn = jest.spyOn(hubDouble.hub, 'signIn').mockReturnValue(answer.promise);
      await render(<SignInScreen onDone={jest.fn()} />);
      await enterAddress();
      await fireEvent.changeText(screen.getByLabelText('Email'), 'me@example.com');
      await fireEvent.changeText(screen.getByLabelText('Password'), 'pw');
      // Two submits in the same tick, before any re-render could disable the button.
      const submit = screen.getByLabelText('Password').props.onSubmitEditing as () => void;
      await act(async () => {
        submit();
        submit();
      });
      // Then the button while the first is still out.
      await fireEvent.press(screen.getByRole('button', { name: 'Signing in…' }));
      expect(signIn).toHaveBeenCalledTimes(1);
      await act(async () => answer.resolve({ status: 'codeRequired', challenge }));
    });

    it('does not go back while the password is with the hub', async () => {
      const pressBack = captureBack();
      const answer = later<SignInResult>();
      jest.spyOn(hubDouble.hub, 'signIn').mockReturnValue(answer.promise);
      const onCancel = jest.fn();
      const onDone = jest.fn();
      await render(<SignInScreen onDone={onDone} onCancel={onCancel} />);
      await enterAddress();
      await enterCredentials();
      expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
      expect(await pressBack()).toBe(true);
      expect(screen.getByLabelText('Password')).toBeOnTheScreen();
      await act(async () => answer.resolve({ status: 'signedIn', hub: testSavedHub() }));
      expect(onDone).toHaveBeenCalled();
      expect(onCancel).not.toHaveBeenCalled();
    });

    it('drops a sign-in answer that arrives after the screen is gone', async () => {
      const answer = later<SignInResult>();
      jest.spyOn(hubDouble.hub, 'signIn').mockReturnValue(answer.promise);
      const onDone = jest.fn();
      await render(<SignInScreen onDone={onDone} />);
      await enterAddress();
      await enterCredentials();
      await screen.unmount();
      await act(async () => answer.resolve({ status: 'signedIn', hub: testSavedHub() }));
      expect(onDone).not.toHaveBeenCalled();
    });

    it('drops an address check after the screen is gone', async () => {
      const answer = later<AddressCheck>();
      jest.spyOn(hubDouble.hub, 'checkAddress').mockReturnValue(answer.promise);
      const errors = jest.spyOn(console, 'error');
      await render(<SignInScreen onDone={jest.fn()} onCancel={jest.fn()} />);
      await enterAddress();
      await screen.unmount();
      await act(async () =>
        answer.resolve({ ok: true, url: 'https://old.example', insecure: false, version: null }),
      );
      expect(errors).not.toHaveBeenCalled();
    });

    it('drops an address check after going back from the screen', async () => {
      const answer = later<AddressCheck>();
      jest.spyOn(hubDouble.hub, 'checkAddress').mockReturnValue(answer.promise);
      const onCancel = jest.fn();
      await render(<SignInScreen onDone={jest.fn()} onCancel={onCancel} />);
      await enterAddress('old.example');
      await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
      expect(onCancel).toHaveBeenCalled();
      await act(async () =>
        answer.resolve({ ok: true, url: 'https://old.example', insecure: false, version: null }),
      );
      expect(screen.getByLabelText('Hub address')).toBeOnTheScreen();
      expect(screen.queryByLabelText('Password')).toBeNull();
    });

    it('locks the address while it is being checked', async () => {
      const answer = later<AddressCheck>();
      jest.spyOn(hubDouble.hub, 'checkAddress').mockReturnValue(answer.promise);
      await render(<SignInScreen onDone={jest.fn()} />);
      await enterAddress('old.example');
      expect(screen.getByLabelText('Hub address').props.editable).toBe(false);
      await act(async () =>
        answer.resolve({ ok: true, url: 'https://old.example', insecure: false, version: null }),
      );
      expect(screen.getByText('Hub: https://old.example')).toBeOnTheScreen();
    });

    it('drops a check for an address that was changed meanwhile', async () => {
      const answer = later<AddressCheck>();
      jest.spyOn(hubDouble.hub, 'checkAddress').mockReturnValue(answer.promise);
      await render(<SignInScreen onDone={jest.fn()} />);
      await enterAddress('old.example');
      // An edit that gets past the lock, such as from autofill.
      const field = screen.getByLabelText('Hub address');
      await act(async () => (field.props.onChangeText as (t: string) => void)('new.example'));
      await act(async () =>
        answer.resolve({ ok: true, url: 'https://old.example', insecure: false, version: null }),
      );
      expect(screen.getByLabelText('Hub address').props.value).toBe('new.example');
      expect(screen.queryByLabelText('Password')).toBeNull();
    });

    it('drops a new code that arrives after going back to the password', async () => {
      const answer = later<ResendCodeResult>();
      await reachCode();
      jest.spyOn(hubDouble.hub, 'resendCode').mockReturnValue(answer.promise);
      await fireEvent.press(screen.getByRole('button', { name: 'Send a new code' }));
      await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
      await act(async () => answer.resolve({ ok: true, challenge }));
      expect(screen.getByLabelText('Password')).toBeOnTheScreen();
      expect(screen.queryByText('A new code is on its way.')).toBeNull();
    });
  });

  describe('back', () => {
    it('goes from the code to the password, also when signing in again', async () => {
      await reachCode({ again: testSavedHub({ signInRequired: true }), onCancel: jest.fn() });
      await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
      expect(screen.getByLabelText('Password')).toBeOnTheScreen();
      expect(screen.getByLabelText('Email').props.value).toBe('me@example.com');
    });

    it('takes the phone back button one step at a time', async () => {
      const pressBack = captureBack();
      hubDouble.answers.checkAddress = {
        ok: true,
        url: 'http://hub',
        insecure: true,
        version: null,
      };
      hubDouble.answers.signIn = { status: 'codeRequired', challenge };
      await render(<SignInScreen onDone={jest.fn()} />);
      await enterAddress('hub');
      await fireEvent.press(screen.getByRole('button', { name: 'Continue with http' }));
      await enterCredentials();
      expect(screen.getByLabelText('One-time code')).toBeOnTheScreen();
      expect(await pressBack()).toBe(true);
      expect(screen.getByLabelText('Password')).toBeOnTheScreen();
      expect(await pressBack()).toBe(true);
      expect(screen.getByText('This hub does not use https')).toBeOnTheScreen();
      expect(await pressBack()).toBe(true);
      expect(screen.getByLabelText('Hub address')).toBeOnTheScreen();
      // On the first step the navigator decides: back to the app, or out of it.
      expect(await pressBack()).toBe(false);
    });
  });

  it('takes a fresh code challenge from the hub after a code', async () => {
    await reachCode();
    const fresh = { ...challenge, otpId: 'otp9' };
    hubDouble.answers.submitCode = { status: 'codeRequired', challenge: fresh };
    await fireEvent.changeText(screen.getByLabelText('One-time code'), '111111');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByText('A new code is on its way.')).toBeOnTheScreen();
    hubDouble.answers.submitCode = { status: 'signedIn', hub: testSavedHub() };
    await fireEvent.changeText(screen.getByLabelText('One-time code'), '222222');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(callsOf('submitCode').at(-1)?.args).toEqual([fresh, '222222']);
  });

  it('asks the hub to replace the expired hub when signing in again', async () => {
    const expired = testSavedHub({ id: 'old', signInRequired: true });
    await render(<SignInScreen again={expired} onDone={jest.fn()} onCancel={jest.fn()} />);
    await enterCredentials();
    expect(callsOf('signIn')[0]?.args[0]).toMatchObject({ replaces: 'old' });
  });

  it('replaces no hub when adding one', async () => {
    await render(<SignInScreen onDone={jest.fn()} />);
    await enterAddress();
    await enterCredentials();
    expect(callsOf('signIn')[0]?.args[0]).not.toHaveProperty('replaces');
  });
});
