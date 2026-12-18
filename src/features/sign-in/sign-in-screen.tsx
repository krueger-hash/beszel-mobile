import { type ComponentRef, useEffect, useRef, useState } from 'react';
import {
  BackHandler,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type TextInput,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { hub, type CodeChallenge, type SavedHub, type SignInResult } from '@/hub';
import { radius, space, touchTarget } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { TextField } from './text-field';
import { addressProblemText, resendProblemText, signInProblemText, text } from './text';

type Step =
  | { name: 'address' }
  | { name: 'insecure'; url: string }
  | { name: 'credentials'; url: string; insecure: boolean }
  | { name: 'code'; url: string; insecure: boolean; challenge: CodeChallenge };

type Busy = 'checking' | 'signingIn' | 'resending';

export interface SignInScreenProps {
  /** A saved hub whose sign-in expired: its address and email are filled in. */
  again?: SavedHub | null;
  /** Called once signed in. */
  onDone: () => void;
  /** Leaves without signing in; absent on first run, when there is nowhere to go back to. */
  onCancel?: () => void;
  /**
   * Whether a password or code is with the hub right now. Leaving then could leave a hub
   * half saved, so the route blocks navigation away while it is true.
   */
  onSigningInChange?: (signingIn: boolean) => void;
}

function firstStep(again: SavedHub | null | undefined): Step {
  if (!again) return { name: 'address' };
  // The http warning shows again: the password is about to travel unencrypted again.
  return again.insecure
    ? { name: 'insecure', url: again.url }
    : { name: 'credentials', url: again.url, insecure: false };
}

/**
 * Adding a hub, step by step: its address, an http warning when it has no https, email
 * and password, and the emailed one-time code when the hub asks for one. The password
 * lives only in this screen's state and is dropped as soon as the hub has answered.
 *
 * One request at a time: a second tap or a keyboard submit while one is out does nothing.
 * Leaving a step or the screen drops the answer of a request still out. While a password
 * or code is with the hub, back does nothing, so a sign-in is never half done.
 */
export function SignInScreen({ again, onDone, onCancel, onSigningInChange }: SignInScreenProps) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState<Step>(() => firstStep(again));
  const [address, setAddress] = useState(again?.url ?? '');
  const [email, setEmail] = useState(again?.email ?? '');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusyState] = useState<Busy | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** The address as typed right now, to drop a check answer for an address since changed. */
  const typedAddress = useRef(address);
  const changeAddress = (next: string) => {
    typedAddress.current = next;
    setAddress(next);
  };
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);
  /** The request out right now, set synchronously so a double tap cannot start two. */
  const inFlight = useRef<Busy | null>(null);
  /** Bumped when the step changes or the screen goes; answers of older requests are dropped. */
  const generation = useRef(0);

  const setBusy = (next: Busy | null) => {
    inFlight.current = next;
    setBusyState(next);
    onSigningInChange?.(next === 'signingIn');
  };

  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );

  /** Starts a request unless one is out; returns a check that its answer is still wanted. */
  const begin = (kind: Busy): (() => boolean) | null => {
    if (inFlight.current) return null;
    setBusy(kind);
    setProblem(null);
    setNotice(null);
    const mine = ++generation.current;
    return () => {
      if (mine !== generation.current) return false;
      setBusy(null);
      return true;
    };
  };

  const go = (next: Step) => {
    generation.current++;
    if (inFlight.current) setBusy(null);
    setProblem(null);
    setNotice(null);
    setStep(next);
  };

  const check = async () => {
    const asked = address;
    const current = begin('checking');
    if (!current) return;
    const result = await hub.checkAddress(asked);
    if (!current()) return;
    // The field is locked while checking; this also covers any edit that slipped through.
    if (typedAddress.current !== asked) return;
    if (!result.ok) {
      setProblem(addressProblemText(result.problem, result.version));
      return;
    }
    go(
      result.insecure
        ? { name: 'insecure', url: result.url }
        : { name: 'credentials', url: result.url, insecure: false },
    );
  };

  const afterSignIn = async (result: SignInResult, from: { url: string; insecure: boolean }) => {
    if (result.status === 'signedIn') {
      setPassword('');
      onDone();
    } else if (result.status === 'codeRequired') {
      setPassword('');
      setCode('');
      const replaced = step.name === 'code';
      go({ name: 'code', ...from, challenge: result.challenge });
      if (replaced) setNotice(text.codeResent);
    } else if (result.problem === 'insecure') {
      go({ name: 'insecure', url: result.url ?? from.url });
    } else {
      setProblem(signInProblemText(result.problem, result.version));
    }
  };

  const signIn = async (url: string, insecure: boolean) => {
    if (email.trim() === '' || password === '') return;
    const current = begin('signingIn');
    if (!current) return;
    const result = await hub.signIn({
      address: url,
      email,
      password,
      allowInsecure: insecure,
      // Signing in again as another user replaces the expired hub, in the hub module, so it
      // happens even if this screen is gone by then.
      ...(again ? { replaces: again.id } : {}),
    });
    if (!current()) return;
    await afterSignIn(result, { url, insecure });
  };

  const submitCode = async (current: Step & { name: 'code' }) => {
    if (code.trim() === '') return;
    const wanted = begin('signingIn');
    if (!wanted) return;
    const result = await hub.submitCode(current.challenge, code.trim());
    if (!wanted()) return;
    await afterSignIn(result, current);
  };

  const resend = async (current: Step & { name: 'code' }) => {
    const wanted = begin('resending');
    if (!wanted) return;
    const result = await hub.resendCode(current.challenge);
    if (!wanted()) return;
    if (result.ok) {
      setStep({ ...current, challenge: result.challenge });
      setCode('');
      setNotice(text.codeResent);
    } else {
      setProblem(resendProblemText(result.problem));
    }
  };

  /** One step back inside the screen, or null when back leaves the screen. */
  const stepBack = (): Step | null => {
    switch (step.name) {
      case 'address':
        return null;
      case 'insecure':
        return again ? null : { name: 'address' };
      case 'credentials':
        if (again) return null;
        return step.insecure ? { name: 'insecure', url: step.url } : { name: 'address' };
      case 'code':
        return { name: 'credentials', url: step.url, insecure: step.insecure };
    }
  };
  const signingIn = busy === 'signingIn';
  const previous = stepBack();
  const hasBack = previous !== null || onCancel !== undefined;
  const onBack = () => {
    if (previous) return go(previous);
    // Leaving: answers still out are not wanted any more.
    generation.current++;
    if (inFlight.current) setBusy(null);
    onCancel?.();
  };

  // The phone's back button: blocked while signing in, otherwise one step back like the
  // arrow. On the first step it falls through to the navigator (or leaves the app).
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (inFlight.current === 'signingIn') return true;
      if (!previous) return false;
      go(previous);
      return true;
    });
    return () => sub.remove();
  });

  return (
    <View style={[styles.flex, { backgroundColor: palette.background }]}>
      {/* Edge to edge, Android no longer resizes the window for the keyboard. */}
      <KeyboardAvoidingView behavior="padding" style={styles.flex}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.content,
            { paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + space.xl },
          ]}>
          <View style={styles.top}>
            {hasBack ? (
              <Pressable
                onPress={onBack}
                disabled={signingIn}
                accessibilityRole="button"
                accessibilityLabel={text.back}
                accessibilityState={{ disabled: signingIn }}
                style={({ pressed }) => [
                  styles.back,
                  { backgroundColor: palette.card },
                  (pressed || signingIn) && styles.pressed,
                ]}>
                <Icon name="back" color={palette.text} size={22} />
              </Pressable>
            ) : null}
          </View>
          <AppText variant="largeTitle" accessibilityRole="header">
            {again ? text.againTitle : text.addTitle}
          </AppText>

          {step.name === 'address' ? (
            <>
              {!onCancel ? <AppText color="textMuted">{text.firstRunIntro}</AppText> : null}
              <TextField
                label={text.addressLabel}
                hint={text.addressHint}
                value={address}
                onChangeText={changeAddress}
                editable={busy !== 'checking'}
                placeholder={text.addressPlaceholder}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="url"
                keyboardType="url"
                textContentType="URL"
                returnKeyType="next"
                onSubmitEditing={() => void check()}
              />
              <Problem text={problem} />
              <Button
                label={busy === 'checking' ? text.checking : text.checkAddress}
                onPress={() => void check()}
                disabled={busy !== null || address.trim() === ''}
              />
            </>
          ) : null}

          {step.name === 'insecure' ? (
            <>
              <View
                accessibilityRole="alert"
                style={[
                  styles.warning,
                  { backgroundColor: palette.card, borderColor: palette.attentionOutline },
                ]}>
                <View style={styles.warningTitle}>
                  <Icon name="warning" color={palette.attention} size={22} />
                  <AppText variant="headline" style={styles.flex}>
                    {text.insecureTitle}
                  </AppText>
                </View>
                <AppText>{text.insecureMessage(step.url)}</AppText>
              </View>
              <View style={styles.actions}>
                <Button
                  label={text.continueInsecure}
                  onPress={() => go({ name: 'credentials', url: step.url, insecure: true })}
                />
                {!again ? (
                  <Button label={text.changeAddress} onPress={() => go({ name: 'address' })} />
                ) : null}
              </View>
            </>
          ) : null}

          {step.name === 'credentials' ? (
            <>
              <View>
                <AppText color="textMuted">{text.hubLine(step.url)}</AppText>
                {step.insecure ? (
                  <AppText variant="caption" color="attention">
                    {text.insecureNote}
                  </AppText>
                ) : null}
              </View>
              <TextField
                label={text.emailLabel}
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="username"
                importantForAutofill="yes"
                keyboardType="email-address"
                returnKeyType="next"
                submitBehavior="submit"
                onSubmitEditing={() => passwordRef.current?.focus()}
              />
              <TextField
                ref={passwordRef}
                label={text.passwordLabel}
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="current-password"
                textContentType="password"
                importantForAutofill="yes"
                returnKeyType="go"
                onSubmitEditing={() => void signIn(step.url, step.insecure)}
              />
              <Problem text={problem} />
              <Button
                label={busy === 'signingIn' ? text.signingIn : text.signIn}
                onPress={() => void signIn(step.url, step.insecure)}
                disabled={busy !== null || email.trim() === '' || password === ''}
              />
            </>
          ) : null}

          {step.name === 'code' ? (
            <>
              <AppText variant="headline">{text.codeTitle}</AppText>
              <AppText color="textMuted">{text.codeMessage(step.challenge.email)}</AppText>
              <TextField
                label={text.codeLabel}
                value={code}
                onChangeText={setCode}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="one-time-code"
                textContentType="oneTimeCode"
                keyboardType="number-pad"
                returnKeyType="go"
                onSubmitEditing={() => void submitCode(step)}
              />
              <Problem text={problem} />
              {notice ? (
                <AppText color="textMuted" accessibilityLiveRegion="polite">
                  {notice}
                </AppText>
              ) : null}
              <View style={styles.actions}>
                <Button
                  label={busy === 'signingIn' ? text.signingIn : text.submitCode}
                  onPress={() => void submitCode(step)}
                  disabled={busy !== null || code.trim() === ''}
                />
                <Button
                  label={busy === 'resending' ? text.resending : text.resendCode}
                  onPress={() => void resend(step)}
                  disabled={busy !== null}
                />
              </View>
            </>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

function Problem({ text: message }: { text: string | null }) {
  if (!message) return null;
  return (
    <AppText color="down" accessibilityRole="alert" accessibilityLiveRegion="assertive">
      {message}
    </AppText>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.lg, gap: space.lg },
  top: { minHeight: touchTarget },
  back: {
    width: touchTarget,
    height: touchTarget,
    borderRadius: touchTarget / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.6 },
  warning: { borderWidth: 1.5, borderRadius: radius.card - 6, padding: space.lg, gap: space.sm },
  warningTitle: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  flex: { flex: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
