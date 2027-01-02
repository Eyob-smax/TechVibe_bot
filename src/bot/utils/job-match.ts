/** What people can choose to hear about. */
export const JOB_FIELDS = {
  frontend: '🎨 Frontend',
  backend: '⚙️ Backend',
  fullstack: '🧩 Full-stack',
  mobile: '📱 Mobile',
  ai: '🤖 AI & data',
  devops: '☁️ DevOps & cloud',
  design: '✏️ Design',
  testing: '🧪 Testing & QA',
} as const;
export const JOB_LIMITS = {
  remote: '🌍 Only remote',
  junior: '🌱 Only junior & internships',
} as const;

export type JobField = keyof typeof JOB_FIELDS;
export type JobLimit = keyof typeof JOB_LIMITS;
export type JobTopic = JobField | JobLimit;

export const isJobTopic = (value: string): value is JobTopic =>
  Object.hasOwn(JOB_FIELDS, value) || Object.hasOwn(JOB_LIMITS, value);

const PATTERNS: Record<JobField, RegExp> = {
  frontend: /front[\s-]?end|\breact\b|\bvue\b|\bangular\b|\bui (?:dev|eng)/i,
  backend:
    /back[\s-]?end|\bnode(?:\.?js)?\b|\bnest(?:js)?\b|\bdjango\b|\blaravel\b|\bspring\b|\bgolang\b|\.net\b|\bapi (?:dev|eng)/i,
  fullstack: /full[\s-]?stack/i,
  mobile: /\bmobile\b|\bandroid\b|\bios\b|flutter|react native|\bswift\b/i,
  ai: /\bai\b|\bml\b|machine learning|\bdata\b|\bllm\b|deep learning|\bnlp\b/i,
  devops:
    /dev[\s-]?ops|\bsre\b|\bcloud\b|kubernetes|\bplatform eng|\binfrastructure\b|site reliability/i,
  design: /\bdesigner?\b|\bux\b|figma/i,
  testing: /\bqa\b|\btest(?:er|ing)\b|quality assurance/i,
};

interface JobText {
  title: string;
  location: string;
  details: string;
}

/** The fields a job is in. Empty when neither the title nor the text says. */
export function fieldsOf(job: JobText): Set<JobField> {
  const find = (text: string) =>
    (Object.keys(PATTERNS) as JobField[]).filter((key) =>
      PATTERNS[key].test(text),
    );
  const inTitle = find(job.title);
  const fields = new Set(inTitle.length ? inTitle : find(job.details));
  // React Native is not a website.
  if (/react native/i.test(job.title) && !/front[\s-]?end/i.test(job.title)) {
    fields.delete('frontend');
  }
  if (fields.has('fullstack')) fields.add('frontend').add('backend');
  return fields;
}

const isRemote = (job: JobText) =>
  /remote|worldwide|anywhere|work from home/i.test(
    `${job.title} ${job.location}`,
  );
const isJunior = (job: JobText) =>
  /\bintern(?:ship)?s?\b|junior|\bjr\b|entry[\s-]level|graduate|trainee/i.test(
    job.title,
  );

/** Whether someone who chose these topics wants to hear about this job. */
export function jobFits(job: JobText, topics: readonly string[]): boolean {
  if (topics.includes('remote') && !isRemote(job)) return false;
  if (topics.includes('junior') && !isJunior(job)) return false;
  const wanted = topics.filter((topic) => Object.hasOwn(JOB_FIELDS, topic));
  if (wanted.length === 0) return true;
  const fields = fieldsOf(job);
  // Better one message too many than a job missed because of its title.
  return fields.size === 0 || wanted.some((one) => fields.has(one as JobField));
}
