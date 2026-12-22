// `pnpm --filter @divportal/brapi-mock start [--fixtures minimal] [--port 4010] [--control]`: runs the mock for E2E and
// development. The token it accepts is `BRAPI_MOCK_TOKEN` (default `mock-token`): a test value, never a real one.
import { parseArgs } from 'node:util';
import { startBrapiMock } from './index.ts';

const { values } = parseArgs({
  options: {
    fixtures: { type: 'string', default: 'minimal' },
    port: { type: 'string', default: '4010' },
    host: { type: 'string', default: '127.0.0.1' },
    control: { type: 'boolean', default: false },
  },
});

const mock = await startBrapiMock({
  fixtures: values.fixtures,
  token: process.env.BRAPI_MOCK_TOKEN ?? 'mock-token',
  port: Number(values.port),
  host: values.host,
  control: values.control,
});
console.log(
  `brapi-mock (${values.fixtures}) at ${mock.url}${values.control ? ' with /__mock control' : ''}`,
);

const stop = () => void mock.close().then(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
