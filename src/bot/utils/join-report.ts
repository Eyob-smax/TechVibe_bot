export interface LinkCount {
  name: string;
  url: string;
  week: number;
  total: number;
}

interface Member {
  status: string;
  is_member?: boolean;
}

const isIn = ({ status, is_member }: Member): boolean =>
  ['creator', 'administrator', 'member'].includes(status) ||
  (status === 'restricted' && is_member === true);

/** Promotions, bans and people leaving arrive as the same kind of update. */
export const hasJoined = (before: Member, after: Member): boolean =>
  !isIn(before) && isIn(after);

const counts = ({ week, total }: Pick<LinkCount, 'week' | 'total'>) =>
  `${week} this week, ${total} in total`;

/** What /links shows the admin: the busiest link first. */
export function joinReport(
  links: LinkCount[],
  other: Pick<LinkCount, 'week' | 'total'>,
  since: Date,
): string {
  const day = since.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  return [
    `📈 People who joined since ${day}`,
    ...[...links]
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
      .map((link) => `${link.name}: ${counts(link)}\n${link.url}`),
    `Without one of these links: ${counts(other)}`,
    'Make another with /links and a name, like /links LinkedIn.',
  ].join('\n\n');
}
