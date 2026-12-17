import { render, screen } from '@testing-library/react-native';

import { setFormatLocale } from '../format';
import { Rings } from '../rings/rings';
import { BarChart, LineChart } from './chart';

// Skia needs a GPU. These tests check what the chart says, not what it draws, and the canvas only
// mounts once the chart has measured its width, which never happens here.
jest.mock('@shopify/react-native-skia', () => ({
  loadData: () => new Promise(() => {}),
  Skia: {},
}));
jest.mock('react-native-gesture-handler', () => ({}));

beforeAll(() => setFormatLocale('en-GB'));
afterAll(() => setFormatLocale(undefined));

const MINUTE = 60_000;
const end = 60 * MINUTE;
const times = [57, 58, 59, 60].map((m) => m * MINUTE);

it('gives a line chart a spoken description', async () => {
  await render(
    <LineChart
      title="CPU"
      range="1h"
      end={end}
      times={times}
      series={[{ label: 'CPU', color: '#f00', values: [12, 88, 40, 47] }]}
      formatValue={(v) => `${v}%`}
    />,
  );
  // The records cover only the last few minutes of the hour, which counts as missing data.
  expect(
    screen.getByRole('image', {
      name: 'CPU, last hour. lowest 12%, highest 88%, latest 47%. Some data is missing.',
    }),
  ).toBeOnTheScreen();
});

it('shows a message instead of empty axes when there is no data', async () => {
  await render(
    <BarChart
      title="GPU"
      range="24h"
      times={[]}
      series={[{ label: 'GPU', color: '#f00', values: [] }]}
      formatValue={(v) => `${v}%`}
    />,
  );
  expect(screen.getByRole('image', { name: 'GPU, last 24 hours. No data.' })).toBeOnTheScreen();
  expect(screen.getByText('No data for this time range')).toBeOnTheScreen();
  expect(screen.queryByText('%', { exact: false })).toBeNull();
});

it('treats a series of only missing values as no data', async () => {
  await render(
    <LineChart
      title="CPU"
      range="1h"
      times={times}
      series={[{ label: 'CPU', color: '#f00', values: [null, null, null, null] }]}
      formatValue={(v) => `${v}%`}
      emptyText="System was down"
    />,
  );
  expect(screen.getByText('System was down')).toBeOnTheScreen();
});

it('gives rings a spoken description', async () => {
  await render(<Rings size={86} values={{ cpu: 47, memory: 72, disk: 58 }} />);
  expect(screen.getByRole('image', { name: 'CPU 47%, memory 72%, disk 58%' })).toBeOnTheScreen();
});
