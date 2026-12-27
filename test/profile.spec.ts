import { BIO, DESCRIPTION } from '../src/bot/utils/profile.js';

it('the profile texts fit the limits of Telegram', () => {
  expect(BIO.length).toBeLessThanOrEqual(120);
  expect(DESCRIPTION.length).toBeLessThanOrEqual(512);
});
