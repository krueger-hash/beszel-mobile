import { act, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { hub } from '@/hub';
import { hubDouble, testSavedHub, testSystem } from '@/hub/testing';

jest.mock('@/hub', () => jest.requireActual('@/hub/testing').mockHubModule());

function Systems() {
  const ids = hub.useSystemIds();
  const { connection } = hub.useHubStatus();
  const canPause = hub.useCanPauseSystems();
  return (
    <>
      <Text>{`${connection} ${canPause ? 'can pause' : 'view only'}`}</Text>
      {ids.map((id) => (
        <Row key={id} id={id} />
      ))}
    </>
  );
}

function Row({ id }: { id: string }) {
  const system = hub.useSystem(id);
  return <Text>{`${system?.name} ${system?.status}`}</Text>;
}

beforeEach(() => hubDouble.reset());

it('puts a screen into any hub state without a network', async () => {
  hubDouble.set({
    hubs: [testSavedHub({ role: 'readonly' })],
    connection: 'live',
    systems: [
      testSystem({ id: 'a', name: 'alpha' }),
      testSystem({ id: 'b', name: 'beta', status: 'down' }),
    ],
  });
  await render(<Systems />);
  expect(screen.getByText('live view only')).toBeOnTheScreen();
  expect(screen.getByText('beta down')).toBeOnTheScreen();

  await act(async () => hubDouble.updateSystem('a', { status: 'paused' }));
  expect(screen.getByText('alpha paused')).toBeOnTheScreen();
});

it('records actions and answers as told', async () => {
  hubDouble.answers.pauseSystem = { ok: false, problem: 'unreachable' };
  await expect(hub.pauseSystem('a')).resolves.toEqual({ ok: false, problem: 'unreachable' });
  expect(hubDouble.calls).toEqual([{ action: 'pauseSystem', args: ['a'] }]);
});
