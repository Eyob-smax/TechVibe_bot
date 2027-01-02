import {
  formatJobAlert,
  formatResourceAlert,
} from '../src/bot/utils/alerts-format.js';

describe('alerts format', () => {
  it('formats a new resource alert with category, escaping, channel link, and mute button', () => {
    const screen = formatResourceAlert({
      id: 3,
      category: 'books',
      title: 'Systems <101>',
      url: 'https://example.com/?a=1&b=2',
      note: 'Fast & clear',
    });

    expect(screen.text).toContain('New Resource Added');
    expect(screen.text).toContain('📚 Books');
    expect(screen.text).toContain(
      '<a href="https://example.com/?a=1&amp;b=2">Systems &lt;101&gt;</a>',
    );
    expect(screen.text).toContain('Fast &amp; clear');
    expect(screen.text).toContain('Built by @devwitheyob');
    expect(screen.buttons[0][0]).toMatchObject({
      callback_data: 'res:cat:books:0',
    });
    expect(screen.buttons[0][1]).toMatchObject({
      url: 'https://t.me/devwitheyob',
    });
    expect(screen.buttons[1][0]).toMatchObject({
      callback_data: 'alert:mute',
    });
  });

  it('links directly to the channel post when a job is published on @devwitheyob', () => {
    const screen = formatJobAlert({
      id: 5,
      title: 'Backend <Dev>',
      location: 'Remote',
      compensation: 'Paid',
      details: 'Build APIs',
      deadline: null,
      status: 'open',
      channelMessageId: 420,
    });

    expect(screen.text).toContain('New Job Posted on @devwitheyob');
    expect(screen.text).toContain('Backend &lt;Dev&gt;');
    expect(screen.text).toContain('Check the full post on @devwitheyob');
    expect(screen.buttons[0][0]).toMatchObject({
      text: '📢 View Job on @devwitheyob',
      url: 'https://t.me/devwitheyob/420',
    });
    expect(screen.buttons[1][0]).toMatchObject({
      callback_data: 'job:view:5',
    });
    expect(screen.buttons[2]).toMatchObject([
      { callback_data: 'pref:open' },
      { callback_data: 'alert:mute' },
    ]);
  });

  it('shows details in the bot and still nudges checking the channel when job is not on the channel', () => {
    const screen = formatJobAlert({
      id: 6,
      title: 'UI Engineer',
      location: 'Addis',
      compensation: null,
      details: 'Build clean & fast React interfaces.',
      deadline: null,
      status: 'open',
      channelMessageId: null,
    });

    expect(screen.text).toContain('New Job Available');
    expect(screen.text).toContain('Build clean &amp; fast React interfaces.');
    expect(screen.text).toContain('check @devwitheyob for more openings');
    expect(screen.buttons[0][0]).toMatchObject({
      callback_data: 'job:view:6',
    });
    expect(screen.buttons[0][1]).toMatchObject({
      text: '📢 Check @devwitheyob',
      url: 'https://t.me/devwitheyob',
    });
    expect(screen.buttons[1]).toMatchObject([
      { callback_data: 'pref:open' },
      { callback_data: 'alert:mute' },
    ]);
  });

  it('uses external link copy for shared external job alerts', () => {
    const chScreen = formatJobAlert({
      id: 9,
      title: 'Backend Link',
      location: 'Remote',
      compensation: null,
      details: 'External ATS role',
      applyUrl: 'https://jobs.example.com/backend',
      status: 'open',
      channelMessageId: 500,
    });
    expect(chScreen.text).toContain('New Shared Job Link on @devwitheyob');
    expect(chScreen.buttons[1][0]).toMatchObject({
      text: '🔗 View & Get Link in Bot',
      callback_data: 'job:view:9',
    });

    const botScreen = formatJobAlert({
      id: 10,
      title: 'Mobile Link',
      location: 'Remote',
      compensation: null,
      details: 'External Flutter role',
      applyUrl: 'https://jobs.example.com/mobile',
      status: 'open',
      channelMessageId: null,
    });
    expect(botScreen.text).toContain('New Shared Job Link');
    expect(botScreen.buttons[0][0]).toMatchObject({
      text: '🔗 View & Get Link in Bot',
      callback_data: 'job:view:10',
    });
  });
});
