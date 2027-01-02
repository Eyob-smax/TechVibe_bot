import { Injectable } from '@nestjs/common';
import { Context, Markup } from 'telegraf';
import { ExpectationsService } from './expectations.service.js';
import { JobsService } from './jobs.service.js';
import { PageReaderService } from './page-reader.service.js';
import type { Screen } from './portfolio/screens.js';
import { QuestionsService } from './questions.service.js';
import { ResourcesService } from './resources.service.js';
import {
  canSkip,
  checkAnswer,
  fillFromPage,
  FORM_FIELDS,
  type FormField,
  type FormKind,
  type FormState,
  nextField,
  questionScreen,
  reviewScreen,
  toJob,
  toResource,
} from './utils/contribute-form.js';
import { mainKeyboard } from './utils/menu-buttons.js';

const HTML = {
  parse_mode: 'HTML' as const,
  link_preview_options: { is_disabled: true },
};
const EXPIRED = 'This form is no longer open. Start again from ➕ Contribute.';

/** Asks for a job or a resource one question at a time. */
@Injectable()
export class ContributeFormService {
  /** People whose answers are being sent: a double tap must not send twice. */
  private readonly sending = new Set<number>();

  constructor(
    private readonly expectations: ExpectationsService,
    private readonly questions: QuestionsService,
    private readonly pages: PageReaderService,
    private readonly jobs: JobsService,
    private readonly resources: ResourcesService,
  ) {}

  async start(ctx: Context, form: FormKind) {
    await this.ask(ctx, { form, data: {} });
  }

  /** Returns whether the message was an answer to the form. */
  async handleExpected(ctx: Context): Promise<boolean> {
    const state = this.state(ctx);
    if (!state) return false;
    const text = (ctx.message as { text?: string } | undefined)?.text ?? '';
    // Everything on one line, as people did before there was a form.
    if (
      state.asking === FORM_FIELDS[state.form][0] &&
      text.split('|').length >= 3
    ) {
      if (state.form === 'resource')
        await this.resources.receiveText(ctx, text);
      else await this.jobs.receiveText(ctx, text, state.form);
      return true;
    }
    if (!state.asking) {
      await ctx.reply('Use the buttons above to send it or change something.');
      return true;
    }
    await this.answer(ctx, state, state.asking, text);
    return true;
  }

  async handleButton(ctx: Context): Promise<boolean> {
    const query = ctx.callbackQuery;
    const data = query && 'data' in query ? query.data : '';
    const start = /^job:submit:(hiring|external)$/.exec(data)?.[1];
    if (start || data === 'res:add') {
      await ctx.answerCbQuery();
      await this.start(ctx, (start as FormKind | undefined) ?? 'resource');
      return true;
    }
    if (!data.startsWith('form:')) return false;

    const state = this.state(ctx);
    if (!state) {
      await ctx.answerCbQuery(EXPIRED, { show_alert: true });
      return true;
    }
    const [, action, ...rest] = data.split(':');
    const value = rest.join(':');
    if (action === 'send') {
      await this.send(ctx, state);
      return true;
    }
    await ctx.answerCbQuery();
    // Old buttons stay on screen; only the current question counts.
    await ctx.editMessageReplyMarkup(undefined).catch(() => undefined);
    if (action === 'cancel') {
      this.expectations.clear(ctx);
      await ctx.reply(
        'Cancelled. Nothing was sent.',
        mainKeyboard(this.questions.isAdmin(ctx)),
      );
    } else if (action === 'edit') {
      const field = value as FormField;
      if (FORM_FIELDS[state.form].includes(field)) {
        const others = { ...state.data };
        delete others[field];
        await this.ask(ctx, { ...state, data: others }, field);
      }
    } else if (action === 'skip' && state.asking) {
      if (canSkip(state.form, state.asking)) {
        await this.ask(ctx, {
          ...state,
          data: { ...state.data, [state.asking]: '' },
        });
      }
    } else if (action === 'set' && state.asking) {
      await this.answer(ctx, state, state.asking, value);
    }
    return true;
  }

  private state(ctx: Context): FormState | undefined {
    const expected = this.expectations.get(ctx);
    return expected?.kind === 'form' ? expected.state : undefined;
  }

  private async answer(
    ctx: Context,
    state: FormState,
    field: FormField,
    text: string,
  ) {
    const checked = checkAnswer(state.form, field, text);
    if (!checked.ok) {
      await ctx.reply(checked.error);
      return;
    }
    const filled = {
      ...state,
      data: { ...state.data, [field]: checked.value },
    };
    if (field !== 'link' || state.data.title !== undefined) {
      await this.ask(ctx, filled);
      return;
    }

    await ctx.sendChatAction('typing').catch(() => undefined);
    const page = await this.pages.read(checked.value);
    // They may have cancelled or started over while the page was loading.
    if (this.state(ctx) !== state) return;
    const known = fillFromPage(filled, page);
    await this.ask(
      ctx,
      known,
      undefined,
      known.data.title
        ? '🔎 I read the page and filled in what I found.'
        : '🔎 I could not read that page, so please tell me yourself.',
    );
  }

  /** Asks the next open question, or shows everything when there is none. */
  private async ask(
    ctx: Context,
    state: FormState,
    field = nextField(state),
    intro?: string,
  ) {
    const next: FormState = { ...state, asking: field };
    this.expectations.set(ctx, { kind: 'form', state: next });
    await this.show(
      ctx,
      field
        ? questionScreen(next, intro)
        : reviewScreen(next, this.questions.isAdmin(ctx)),
    );
  }

  private async show(ctx: Context, screen: Screen) {
    await ctx.reply(screen.text, {
      ...HTML,
      ...Markup.inlineKeyboard(screen.buttons),
    });
  }

  private async send(ctx: Context, state: FormState) {
    const userId = ctx.from?.id ?? 0;
    if (this.sending.has(userId)) {
      await ctx.answerCbQuery();
      return;
    }
    if (nextField(state)) {
      await ctx.answerCbQuery('Answer the last question first.');
      return;
    }
    this.sending.add(userId);
    try {
      const checked =
        state.form === 'resource' ? toResource(state) : toJob(state);
      if (!checked.ok) {
        await ctx.answerCbQuery(checked.error, { show_alert: true });
        return;
      }
      await ctx.answerCbQuery();
      await ctx.editMessageReplyMarkup(undefined).catch(() => undefined);
      if (state.form === 'resource') {
        await this.resources.receive(ctx, checked.data as never);
      } else {
        await this.jobs.receive(ctx, checked.data as never);
      }
    } finally {
      this.sending.delete(userId);
    }
  }
}
