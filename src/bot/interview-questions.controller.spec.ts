import { jest } from '@jest/globals';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { DatabaseService } from '../database/database.service.js';
import type { ExpectationsService } from './expectations.service.js';
import { InterviewQuestionsController } from './interview-questions.controller.js';
import { InterviewQuestionsService } from './interview-questions.service.js';
import type { QuestionsService } from './questions.service.js';
import type { ReferralsService } from './referrals.service.js';
import type { StatsService } from './stats.service.js';
import type { SubmissionsService } from './submissions.service.js';

function makeController() {
  const rows: Array<{
    id: number;
    question: string;
    options: string[];
    correctOptionId: number;
    explanation?: string | null;
    createdAt: Date;
  }> = [];
  let nextId = 1;

  const database = {
    interviewQuestion: {
      findMany: jest.fn(({ take }: { take: number }) =>
        Promise.resolve(rows.slice(0, take)),
      ),
      create: jest.fn(
        ({
          data,
        }: {
          data: {
            question: string;
            options: string[];
            correctOptionId: number;
            explanation?: string;
          };
        }) => {
          const saved = { id: nextId++, ...data, createdAt: new Date() };
          rows.push(saved);
          return Promise.resolve(saved);
        },
      ),
      count: jest.fn(() => Promise.resolve(rows.length)),
      deleteMany: jest.fn(({ where }: { where: { id: number } }) => {
        const idx = rows.findIndex((r) => r.id === where.id);
        if (idx === -1) return Promise.resolve({ count: 0 });
        rows.splice(idx, 1);
        return Promise.resolve({ count: 1 });
      }),
    },
  } as unknown as DatabaseService;

  const service = new InterviewQuestionsService(
    database,
    {} as ExpectationsService,
    {} as QuestionsService,
    {} as ReferralsService,
    {} as SubmissionsService,
    {} as StatsService,
  );
  return { controller: new InterviewQuestionsController(service) };
}

describe('InterviewQuestionsController', () => {
  it('creates, lists, and deletes an interview question', async () => {
    const { controller } = makeController();
    const created = await controller.create({
      question: 'What does HTTP 409 mean?',
      options: ['Not Found', 'Conflict', 'Forbidden'],
      correctOptionId: 1,
      explanation: 'The request conflicts with current resource state.',
    });
    expect(created).toMatchObject({
      id: 1,
      question: 'What does HTTP 409 mean?',
      correctOptionId: 1,
      total: 1,
    });

    const list = await controller.list(10);
    expect(list).toHaveLength(1);

    const removed = await controller.remove(1);
    expect(removed).toEqual({ deleted: true, id: 1 });

    await expect(controller.remove(1)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('rejects invalid options/correctOptionId and secrets', async () => {
    const { controller } = makeController();
    await expect(
      controller.create({
        question: 'Bad index?',
        options: ['A', 'B'],
        correctOptionId: 5,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      controller.create({
        question: 'Secret leak?',
        options: ['ghp_123456789012345678901234567890123456', 'Safe'],
        correctOptionId: 1,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
