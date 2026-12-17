import { render, screen } from '@testing-library/react-native';

import { TabButton } from './tab-button';

it('tells screen readers which tab is open', async () => {
  await render(<TabButton icon="alerts" label="Alerts" isFocused />);
  expect(screen.getByRole('tab', { name: 'Alerts', selected: true })).toBeOnTheScreen();
});
