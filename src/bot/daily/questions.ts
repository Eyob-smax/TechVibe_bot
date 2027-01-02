/**
 * The daily interview questions, three a day in this order.
 *
 * Each one is asked in a published list of interview questions; `source` links to
 * it there. The answers and explanations are our own words. For the next month,
 * add questions at the end: the bot takes them over when it starts.
 */
export interface DailyQuestion {
  topic: keyof typeof TOPICS;
  question: string;
  right: string;
  wrong: [string, string, string];
  why: string;
  source: string;
}

export const TOPICS = {
  backend: 'Backend',
  databases: 'Databases',
  design: 'System design',
  code: 'Node & TypeScript ideas',
} as const;

export const DAILY_QUESTIONS: DailyQuestion[] = [
  // Day 1
  {
    topic: 'backend',
    question: 'Why do we put so much effort into making services stateless?',
    right: 'Any copy of the service can handle any request',
    wrong: [
      'The service no longer needs a database to store data',
      'Requests no longer need to be authenticated',
      'Each user always reaches the same server',
    ],
    why: "When nothing about the user lives in the server's memory, you can add, remove or restart copies freely. The state moves to a shared place, like a database or Redis.",
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#statelessness',
  },
  {
    topic: 'databases',
    question:
      'You load 50 posts, and then the author of each post with its own query. What is this called, and what fixes it?',
    right: 'The N+1 problem; load all the authors in one query',
    wrong: [
      'A deadlock; lock the posts first',
      'A full table scan; add more memory to the database server',
      'A dirty read; raise the isolation level',
    ],
    why: 'That is 51 queries where 2 or 1 would do. Use a join, or fetch the authors with one IN query.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#n1-problem',
  },
  {
    topic: 'design',
    question:
      'A system answers each request in 2 seconds, and handles 10,000 of them per second. What can you say about it?',
    right: 'High throughput, and also high latency',
    wrong: [
      'Low throughput and low latency',
      'High throughput, which means that latency is low',
      'Nothing, they are the same thing',
    ],
    why: "Latency is the time for one request; throughput is how many you finish per second. Good throughput does not make one user's wait shorter.",
    source:
      'https://github.com/donnemartin/system-design-primer#latency-vs-throughput',
  },
  // Day 2
  {
    topic: 'code',
    question:
      'How can a server with a single main thread handle thousands of connections?',
    right: 'It does not wait for I/O; it continues with other work',
    wrong: [
      'It starts a new process for each user and stops it afterwards',
      'It answers only one user per second',
      'It gives each connection its own CPU core',
    ],
    why: 'Most requests spend their time waiting for a database or network. An event loop uses that time for others. Node and nginx work like this.',
    source:
      'https://github.com/learning-zone/nodejs-basics#q-if-nodejs-is-single-threaded-then-how-it-handles-concurrency',
  },
  {
    topic: 'backend',
    question: 'What is a race condition?',
    right: 'The result depends on which operation happens to run first',
    wrong: [
      'Two servers compete to answer the same request faster',
      'Two servers receive the same request and both send an answer',
      'Two threads wait for each other forever',
    ],
    why: 'Two requests read a balance of 100, both subtract 30, and both write 70. One update is lost. Fix it with a lock, a transaction or an atomic update.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#race-conditions',
  },
  {
    topic: 'databases',
    question:
      'Why does WHERE email = NULL return no rows, even when some emails are empty?',
    right: 'Comparing anything with NULL gives unknown, not true',
    wrong: [
      'NULL is stored as an empty string',
      'The column needs an index before NULL can be found',
      'NULL rows are hidden from SELECT',
    ],
    why: 'NULL means we do not know the value, so the comparison is unknown too. Use IS NULL.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#null-is-special',
  },
  // Day 3
  {
    topic: 'design',
    question:
      'The network between two data centres is cut. What does the CAP theorem say you must choose between?',
    right: 'Consistency and availability',
    wrong: [
      'Speed and cost',
      'Security and performance',
      'Consistency and durability',
    ],
    why: 'Either refuse some requests to stay correct, or keep answering and risk old data. When the network works, you can have both.',
    source: 'https://github.com/donnemartin/system-design-primer#cap-theorem',
  },
  {
    topic: 'backend',
    question:
      'Two transactions each hold a lock the other one needs. What is a common way to prevent this?',
    right: 'Always take the locks in the same order',
    wrong: [
      'Take more locks, earlier',
      'Let both transactions retry their last query until one wins',
      'Give both transactions higher priority',
    ],
    why: 'If everyone locks A before B, nobody can hold B while waiting for A. That breaks the circle a deadlock needs.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#deadlocks',
  },
  {
    topic: 'code',
    question:
      'In a server with an event loop, one request runs a heavy calculation for 5 seconds. What happens to the others?',
    right: 'They all wait',
    wrong: [
      'Nothing, they run in parallel',
      'They are moved to another server',
      'They fail immediately',
    ],
    why: 'The loop can only do one thing at a time. Move heavy work to a worker thread, another process or a queue.',
    source:
      'https://github.com/learning-zone/nodejs-basics#q-how-nodejs-prevents-blocking-code',
  },
  // Day 4
  {
    topic: 'databases',
    question:
      'Money leaves one account but the server crashes before it reaches the other. Which ACID property prevents this?',
    right: 'Atomicity',
    wrong: ['Consistency', 'Isolation', 'Durability'],
    why: 'Atomicity means all or nothing: the whole transfer happens, or none of it does. Durability is about keeping what was already committed.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#acid',
  },
  {
    topic: 'design',
    question:
      'A request needs two services in sequence, each available 99.9% of the time. What is the total?',
    right: 'About 99.8%',
    wrong: ['About 99.9%', 'About 99.99%', 'Exactly 100%'],
    why: 'In sequence you multiply: 0.999 × 0.999. Every required part lowers the total. Two copies in parallel would raise it.',
    source:
      'https://github.com/donnemartin/system-design-primer#availability-in-parallel-vs-in-sequence',
  },
  {
    topic: 'backend',
    question:
      'When is asynchronous communication between two systems a good choice?',
    right: 'When the caller does not need the result right away',
    wrong: [
      'When the caller needs the answer before it can continue',
      'When both systems must always be online together',
      'When messages must never be stored anywhere',
    ],
    why: 'Sending a receipt by email can wait, so put it in a queue. The user gets a fast answer, and the work survives if the other system is down for a while.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#async-communication',
  },
  // Day 5
  {
    topic: 'databases',
    question: 'When does it make sense to denormalise a database?',
    right: 'When reads are frequent and joins have become too slow',
    wrong: [
      'When the same data is changed by many users all the time',
      'When you want to save disk space',
      'At the start of every new project',
    ],
    why: 'You copy data to read it faster, and pay for it by updating every copy. Start normalised, and measure first.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#normalization',
  },
  {
    topic: 'code',
    question:
      'You call three independent services at once and want every result, even if one fails. What do you need?',
    right: 'Wait for all, and collect successes and failures',
    wrong: [
      'Stop at the first failure',
      'Take only the fastest answer',
      'Call them one after the other',
    ],
    why: 'In JavaScript this is Promise.allSettled. Promise.all gives up at the first failure, and Promise.race takes the first to finish.',
    source:
      'https://github.com/learning-zone/nodejs-basics#q-what-is-the-difference-between-promiseall-promiseallsettled-promiserace-and-promiseany',
  },
  {
    topic: 'design',
    question:
      'In active-passive failover, how does the standby know it must take over?',
    right: 'The heartbeats from the active server stop',
    wrong: [
      'A user reports the problem',
      'It compares its data every hour',
      'It always handles half of the traffic',
    ],
    why: 'If the heartbeat stops, the passive server takes over the address. Anything not copied yet can be lost.',
    source:
      'https://github.com/donnemartin/system-design-primer#active-passive',
  },
  // Day 6
  {
    topic: 'backend',
    question:
      'What is the main danger of making a remote call look like a local function call?',
    right: 'It hides that the network can be slow or fail',
    wrong: [
      'It makes the code impossible to test',
      'It only works inside one programming language',
      'It always sends data without encryption',
    ],
    why: 'A local call does not time out or get lost halfway; a remote one can. Plan for timeouts, retries and partial failure.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#pitfalls-of-rpc',
  },
  {
    topic: 'databases',
    question: 'What is the typical pitfall of lazy loading in an ORM?',
    right: 'Many small hidden queries',
    wrong: [
      'Loading the whole table at startup',
      'Writes that are never saved',
      'Columns in the wrong order',
    ],
    why: 'Each time the code touches a relation, a query runs. In a loop that becomes the N+1 problem, and the code does not show it.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#lazy-loading',
  },
  {
    topic: 'design',
    question:
      'What happens the first time someone requests a file from a pull CDN?',
    right: 'It is slow, because the CDN fetches it from your server',
    wrong: [
      'It fails until you upload the file',
      'It comes from the nearest user',
      'It fails until you have uploaded the file to every CDN location',
    ],
    why: 'After that the CDN keeps a copy until it expires. With a push CDN, you upload files yourself before anyone asks.',
    source: 'https://github.com/donnemartin/system-design-primer#pull-cdns',
  },
  // Day 7
  {
    topic: 'backend',
    question:
      'An order is placed, and billing, email and analytics all need to know. Which style fits best?',
    right: 'Publish/subscribe',
    wrong: [
      'Request/reply to each one in turn',
      'A shared global variable',
      'One long database transaction',
    ],
    why: 'The order service announces the event once, and each system listens for itself. You can add a fourth listener without changing the order service.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#requestreply-vs-publishsubscribe',
  },
  {
    topic: 'code',
    question:
      'How do you send a 10 GB file to a user from a server with 1 GB of memory?',
    right: 'Stream it in small pieces',
    wrong: [
      'Read it all, then send it',
      'Compress it in memory first',
      'Store it in a variable per user',
    ],
    why: 'A stream reads a piece, sends it and forgets it, so memory stays low however large the file is.',
    source:
      'https://github.com/learning-zone/nodejs-basics#q-how-to-handle-large-data-in-nodejs',
  },
  {
    topic: 'databases',
    question: 'How should changes to a database schema be managed?',
    right: 'As versioned scripts kept with the code',
    wrong: [
      'By hand, directly in production',
      'By deleting and recreating the database',
      'Only by changing the ORM models',
    ],
    why: 'Every environment gets the same steps in the same order, and you can review them like any other code.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#schema-migrations',
  },
  // Day 8
  {
    topic: 'backend',
    question:
      'Why are long-lived transactions across several services discouraged?',
    right: 'They hold locks for a long time and block others',
    wrong: [
      'They need every service to use the same kind of database',
      'They can never be rolled back',
      'They only work with NoSQL databases',
    ],
    why: 'While the transaction waits for a slow service, its locks stop other work. Sagas use short local transactions instead.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#long-lived-transactions',
  },
  {
    topic: 'design',
    question:
      'You want /video requests to go to other servers than /billing. What do you need?',
    right: 'A layer 7 load balancer',
    wrong: [
      'A layer 4 load balancer',
      'A bigger DNS record',
      'A separate DNS name for every path',
    ],
    why: 'Layer 7 can read the HTTP request, including the path. Layer 4 only sees addresses and ports, so it is faster but cannot decide this.',
    source:
      'https://github.com/donnemartin/system-design-primer#layer-7-load-balancing',
  },
  {
    topic: 'databases',
    question:
      'A page is slow and you suspect the database. What do you do first?',
    right: 'Look at the slow query log and the query plan',
    wrong: [
      'Add an index to every column',
      'Move the data to a NoSQL database, which is faster',
      "Double the server's memory",
    ],
    why: 'Measure before you change anything. The plan shows if the database reads the whole table or uses an index.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#slowest-queries',
  },
  // Day 9
  {
    topic: 'backend',
    question:
      'In a saga, payment succeeded but shipping failed. What does a compensation do?',
    right: 'Runs a new action that undoes the effect, like a refund',
    wrong: [
      'Rolls the payment database back to the moment before the order',
      'Retries shipping until it works',
      'Deletes the payment record from the log',
    ],
    why: 'The payment was already committed, so it cannot be rolled back. A compensation is a new business action that makes up for it.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#sagas-and-compensations',
  },
  {
    topic: 'code',
    question:
      'PUT /users/5 is sent twice by mistake. Why is that usually safe?',
    right: 'PUT is idempotent: twice has the same effect as once',
    wrong: [
      'The server always ignores the second one',
      'PUT never changes any data',
      'The browser notices the repeated request and blocks the second',
    ],
    why: 'PUT replaces the whole resource with what you send. PATCH changes a part, and POST twice may create two things.',
    source:
      'https://github.com/learning-zone/nodejs-basics#q-what-is-difference-between-put-and-patch',
  },
  {
    topic: 'design',
    question: 'You have only one web server. Is a reverse proxy still useful?',
    right: 'Yes, for TLS, caching and hiding the server',
    wrong: [
      'No, it needs at least two servers',
      'No, it would only add a delay to each request',
      "Yes, it doubles the server's memory",
    ],
    why: 'A load balancer makes sense with several servers. A reverse proxy helps with one: security, compression, static files.',
    source:
      'https://github.com/donnemartin/system-design-primer#load-balancer-vs-reverse-proxy',
  },
  // Day 10
  {
    topic: 'backend',
    question: 'Which of these is real two-factor authentication?',
    right: 'A password and a code from your phone',
    wrong: [
      'A password and a PIN',
      "A password and your mother's maiden name",
      'Two different passwords',
    ],
    why: 'The factors must be of different kinds: something you know, something you have, something you are. Two things you know are still one factor.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#2-fa',
  },
  {
    topic: 'databases',
    question:
      'You change your profile photo and a friend still sees the old one for a few seconds. What is this?',
    right: 'Eventual consistency',
    wrong: ['A lost update', 'A dirty read', 'A broken transaction'],
    why: 'The copies do not agree yet, but they will if no new changes come. That is fine for a photo, and not for a bank balance.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#eventual-consistency',
  },
  {
    topic: 'design',
    question: 'What is a typical disadvantage of horizontal scaling?',
    right: 'More servers to manage, and they cannot keep sessions locally',
    wrong: [
      'It only works when all users are in one country',
      'It is limited by the size of the largest machine that you can buy',
      'It only works for databases',
    ],
    why: 'Scaling out means many ordinary machines. Being limited by the largest machine is the problem of scaling up.',
    source:
      'https://github.com/donnemartin/system-design-primer#horizontal-scaling',
  },
  // Day 11
  {
    topic: 'backend',
    question: 'What is the safest way to keep passwords out of your logs?',
    right: 'Remove sensitive fields before anything is logged',
    wrong: [
      'Keep the logs on a private server that only admins can open',
      'Delete the logs every week',
      'Log passwords only when a login fails',
    ],
    why: 'Logs are copied, shared and kept for a long time. Even a failed password is often almost the right one.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#confidential-data-in-logs',
  },
  {
    topic: 'code',
    question:
      'You run 5 copies of an API and limit users to 100 requests a minute. Where should the count be kept?',
    right: 'In a shared store, like Redis',
    wrong: [
      'In the memory of each copy',
      "In the user's browser",
      'In the log files',
    ],
    why: 'With a count per copy, a user could make up to 500 requests. All copies must see the same number.',
    source:
      'https://github.com/learning-zone/nodejs-basics#q-how-to-implement-rate-limiting-in-nodejs',
  },
  {
    topic: 'databases',
    question: 'When does a document database fit better than a relational one?',
    right: 'When each record is read as a whole and its shape varies',
    wrong: [
      'When you need to join many tables and keep strict rules between them',
      'When the data is mostly numbers',
      'When most queries are reports over all data',
    ],
    why: 'A product with its own set of attributes is a natural document. Data with many relations is easier to keep correct in a relational database.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#document-and-relational-dbs',
  },
  // Day 12
  {
    topic: 'backend',
    question: 'What is the most reliable fix for SQL injection?',
    right: 'Parameterised queries',
    wrong: [
      'Hiding database errors from users',
      'Checking the input in the browser',
      'Removing the word DROP from the input',
    ],
    why: 'With parameters, the database gets the query and the data separately, so input can never become part of the command.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#sql-injection',
  },
  {
    topic: 'design',
    question:
      'You shard users by country, and one country has 80% of them. What is the problem?',
    right: 'One shard gets most of the load',
    wrong: [
      'Queries by user id stop working',
      'The shards must all be in one city',
      'Every shard must hold all the data',
    ],
    why: 'This is a hot shard. A hash of the user id spreads people more evenly.',
    source: 'https://github.com/donnemartin/system-design-primer#sharding',
  },
  {
    topic: 'databases',
    question: 'What makes an index a "covering" index for a query?',
    right: 'It contains every column the query needs',
    wrong: [
      'It covers every row of the table',
      'It is built on the primary key of the table',
      'It is kept fully in memory',
    ],
    why: 'The database can answer from the index alone, without visiting the table for each row.',
    source:
      'https://github.com/learning-zone/sql-basics#q-what-is-a-covering-index-in-sql-server',
  },
  // Day 13
  {
    topic: 'code',
    question: 'What should a server do first when it is told to shut down?',
    right: 'Stop taking new requests and finish the open ones',
    wrong: [
      'Exit at once',
      'Delete its temporary files',
      'Close the database connections so that no data can change',
    ],
    why: 'Then it closes database connections and exits. Otherwise each deployment cuts off people in the middle of something.',
    source:
      'https://github.com/learning-zone/nodejs-basics#q-how-to-gracefully-shutdown-nodejs-server',
  },
  {
    topic: 'backend',
    question:
      "A comment on your site contains a <script> tag and runs in other people's browsers. What is the main fix?",
    right: 'Escape user content when you show it',
    wrong: [
      'Use HTTPS on every page',
      'Encrypt each comment before saving it',
      'Limit comments to 200 characters',
    ],
    why: 'This is cross-site scripting. Escaping turns the tag into plain text. A Content Security Policy is a good second layer.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#xss',
  },
  {
    topic: 'design',
    question:
      'Your system reads 1,000 times for every write, and the joins are slow. What does denormalisation do?',
    right: 'Stores copies of data so reads need fewer joins',
    wrong: [
      'Splits tables further, so nothing is stored more than once',
      'Moves old rows to cheaper storage',
      'Encrypts columns that are read often',
    ],
    why: 'Writes get harder because the copies must stay equal. With so many more reads than writes, that is often worth it.',
    source:
      'https://github.com/donnemartin/system-design-primer#denormalization',
  },
  // Day 14
  {
    topic: 'databases',
    question: 'How many clustered indexes can a table have, and why?',
    right: 'One, because the rows are stored in its order',
    wrong: [
      'As many as it has columns',
      'Two, one for reads and one for writes',
      'None, if it has a primary key',
    ],
    why: 'A clustered index decides how the rows themselves are stored, and they can only have one order. Other indexes point to the rows.',
    source:
      'https://github.com/learning-zone/sql-basics#q-what-is-the-difference-between-clustered-and-non-clustered-index',
  },
  {
    topic: 'backend',
    question: 'Why does a cross-site request forgery (CSRF) attack work?',
    right: 'The browser sends your cookies along by itself',
    wrong: [
      'The attacker can read your password',
      'The server does not use HTTPS for its login page',
      'The attacker runs a script inside your site',
    ],
    why: 'A bad site makes your browser send a request, and your login cookie goes with it. SameSite cookies and CSRF tokens stop that.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#cross-site-forgery-attack',
  },
  {
    topic: 'code',
    question:
      'Why is a slow hash like bcrypt or Argon2 better for passwords than SHA-256?',
    right: 'Guessing millions of passwords takes far longer',
    wrong: [
      'It makes the login page faster',
      'The owner of the site can decrypt it when a user forgets it',
      'It produces shorter results',
    ],
    why: 'SHA-256 is made to be fast, which helps an attacker with a stolen database. Slow hashes with a salt make each guess expensive.',
    source:
      'https://github.com/learning-zone/nodejs-basics#q-how-to-hash-passwords-securely-in-nodejs',
  },
  // Day 15
  {
    topic: 'design',
    question:
      'A user saves a comment, reloads, and it is missing. Reads go to a replica. What happened?',
    right: 'The replica has not received the write yet',
    wrong: [
      'The write was rolled back because the page was reloaded',
      'The replica deleted the comment',
      "The user's browser is too old",
    ],
    why: "This is replication lag. A common fix is to read from the main database for a short time after a user's own write.",
    source:
      'https://github.com/donnemartin/system-design-primer#master-slave-replication',
  },
  {
    topic: 'databases',
    question:
      'What do you usually give up when you raise the transaction isolation level?',
    right: 'Concurrency: transactions wait or fail more often',
    wrong: [
      'Durability: a commit can be lost when the server restarts',
      'Security: more users can see the data',
      'Storage: each row takes twice the space',
    ],
    why: "Stricter levels prevent more surprises, like dirty or repeated reads that change, but transactions get in each other's way more.",
    source:
      'https://github.com/learning-zone/sql-basics#q-what-are-the-different-transaction-isolation-levels-in-sql-server',
  },
  {
    topic: 'backend',
    question:
      'Someone controls the Wi-Fi you use. How does HTTPS protect you from a man in the middle?',
    right: 'It encrypts the traffic and proves who the server is',
    wrong: [
      'It hides your device from everyone else on the same Wi-Fi',
      'It checks that the site is free of malware',
      'It blocks all other devices on the Wi-Fi',
    ],
    why: 'Encryption alone is not enough: without the certificate check you could have a private conversation with the attacker.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#mitm-attack',
  },
  // Day 16
  {
    topic: 'backend',
    question:
      'Which cookie setting stops JavaScript from reading a session cookie?',
    right: 'HttpOnly',
    wrong: ['Secure', 'SameSite', 'Max-Age'],
    why: 'HttpOnly keeps the cookie away from scripts, so an XSS bug cannot simply copy it. Secure means HTTPS only; SameSite limits requests from other sites.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#stealing-sessions',
  },
  {
    topic: 'databases',
    question:
      'You want only the customers with more than 5 orders, using GROUP BY. Where does that condition go?',
    right: 'HAVING',
    wrong: ['WHERE', 'ORDER BY', 'ON'],
    why: 'WHERE filters rows before they are grouped. HAVING filters the groups, so it can use COUNT(*).',
    source:
      'https://github.com/learning-zone/sql-basics#q-what-is-the-difference-between-having-and-where',
  },
  {
    topic: 'design',
    question: 'With cache-aside, what happens on a cache miss?',
    right: 'The application reads the database and fills the cache',
    wrong: [
      'The cache loads the value from the database by itself and returns it',
      'The user gets an error and tries again',
      'The database writes to the cache',
    ],
    why: 'The application does the work, so only requested data is cached. The first request is slow, and data can get old without an expiry time.',
    source: 'https://github.com/donnemartin/system-design-primer#cache-aside',
  },
  // Day 17
  {
    topic: 'code',
    question: 'What is true about the data inside a normal signed JWT?',
    right: 'Anyone can read it, but not change it unnoticed',
    wrong: [
      'Nobody can read it without the secret key of the server',
      'Anyone can read and change it',
      'It is deleted after the first use',
    ],
    why: 'The signature proves who made it; the content is only encoded. Never put secrets in it, and keep its lifetime short.',
    source:
      'https://github.com/learning-zone/nodejs-basics#q-how-to-use-json-web-token-jwt-for-authentication-in-nodejs',
  },
  {
    topic: 'backend',
    question:
      'Why is opening a new TCP connection for every request expensive?',
    right: 'Each one needs a handshake before any data is sent',
    wrong: [
      'Each one needs a new IP address from the network provider',
      'TCP sends every packet twice',
      'The server must restart its listener',
    ],
    why: 'The handshake costs a full round trip, and TLS adds more. That is why we keep connections open and use pools.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#tcp-sockets',
  },
  {
    topic: 'databases',
    question: 'Why is UNION ALL usually faster than UNION?',
    right: 'It does not remove duplicates',
    wrong: [
      'It runs on several servers',
      'It stops as soon as it finds a match',
      'It skips rows with NULL',
    ],
    why: 'UNION has to compare all rows to drop the doubles. If duplicates are impossible or fine, use UNION ALL.',
    source:
      'https://github.com/learning-zone/sql-basics#q-what-is-the-difference-between-union-and-union-all',
  },
  // Day 18
  {
    topic: 'design',
    question: 'What does a write-through cache do on every write?',
    right: 'Writes to the cache, which writes to the database before answering',
    wrong: [
      'Writes to the cache, answers at once, and updates the database later',
      'Writes only to the database',
      'Empties the whole cache',
    ],
    why: 'The cache is never behind, but every write is slower. Writing to the database later is write-behind.',
    source: 'https://github.com/donnemartin/system-design-primer#write-through',
  },
  {
    topic: 'backend',
    question: 'How does immutability make concurrent code safer?',
    right: 'Data that never changes cannot be changed halfway through a read',
    wrong: [
      'It gives every thread its own CPU core, so threads never have to share',
      'It encrypts the data between threads',
      'It makes all reads happen in order',
    ],
    why: 'Race conditions need something that changes. If a value is replaced instead of modified, readers always see a complete one.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#immutability',
  },
  {
    topic: 'code',
    question: 'Why does OFFSET 1000000 LIMIT 20 get slow on a big table?',
    right: 'The database still walks over the first million rows',
    wrong: [
      'LIMIT only works on small tables',
      'It locks the whole table until all the pages have been read',
      'It returns all rows to the server',
    ],
    why: 'Cursor pagination asks for "20 rows after this id" instead, and an index can jump right there.',
    source:
      'https://github.com/learning-zone/nodejs-basics#q-how-to-implement-pagination-in-a-nodejs-rest-api',
  },
  // Day 19
  {
    topic: 'databases',
    question:
      'You need a list of all users, including those without any orders. Which join from users to orders do you use?',
    right: 'LEFT JOIN',
    wrong: ['INNER JOIN', 'CROSS JOIN', 'RIGHT JOIN'],
    why: 'LEFT JOIN keeps every row of the left table and fills the missing order with NULL. INNER JOIN would drop users without orders.',
    source: 'https://github.com/learning-zone/sql-basics#q-what-is-a-left-join',
  },
  {
    topic: 'design',
    question: 'What is the main risk of a write-behind cache?',
    right: 'Losing data if the cache fails before it is saved',
    wrong: [
      'Every write becomes slower',
      'Reads can never use the cache',
      'The database receives every write twice and must remove the copies',
    ],
    why: 'The cache answers first and saves to the database later. That is fast, but the newest writes exist only in the cache for a moment.',
    source:
      'https://github.com/donnemartin/system-design-primer#write-behind-write-back',
  },
  {
    topic: 'backend',
    question: 'What do we want in well-designed code?',
    right: 'High cohesion and low coupling',
    wrong: [
      'Low cohesion and high coupling',
      'High cohesion and high coupling',
      'Low cohesion and low coupling',
    ],
    why: 'Cohesion: things that belong together are together. Coupling: how much one part must know about another. Good parts are focused and independent.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#cohesion-vs-coupling',
  },
  // Day 20
  {
    topic: 'databases',
    question: 'Which of these is typical OLAP work?',
    right: 'Total sales per region over the last five years',
    wrong: [
      'Adding an item to a cart',
      "Changing a user's password",
      'Booking one seat on a flight',
    ],
    why: 'OLAP reads huge amounts of data to analyse it. OLTP handles many small, fast transactions, like the other three.',
    source:
      'https://github.com/learning-zone/sql-basics#q-what-is-the-difference-between-oltp-and-olap',
  },
  {
    topic: 'code',
    question:
      'Why should a dependency lock file be committed to the repository?',
    right: 'So everyone installs exactly the same versions',
    wrong: [
      'So nobody can add dependencies',
      'So that nobody can add or update packages without asking',
      'So the packages work offline',
    ],
    why: 'The main file says which versions are acceptable; the lock file says which were really used. It prevents "works on my machine".',
    source:
      'https://github.com/learning-zone/nodejs-basics#q-what-is-package-lockjson-and-why-is-it-important',
  },
  {
    topic: 'design',
    question:
      'A user uploads a video that takes ten minutes to process. What should the server do?',
    right: 'Put a job in a queue and answer right away',
    wrong: [
      'Ask the user to come back at night',
      'Process it in the browser',
      'Keep the connection open until the video is completely done',
    ],
    why: 'A worker takes the job from the queue, and the user sees the progress. The web server stays free for others.',
    source:
      'https://github.com/donnemartin/system-design-primer#message-queues',
  },
  // Day 21
  {
    topic: 'backend',
    question:
      'A class receives its database client from outside instead of creating it. What is the main benefit?',
    right: 'You can swap it, for example for a fake one in tests',
    wrong: [
      'The database answers faster',
      'The class uses less memory',
      'The class no longer needs to handle errors from the database',
    ],
    why: 'This is dependency injection, a form of inversion of control. The class depends on what it needs, not on how it is built.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#inversion-of-control',
  },
  {
    topic: 'databases',
    question: 'Which of these clauses does SQL logically process first?',
    right: 'FROM',
    wrong: ['SELECT', 'WHERE', 'ORDER BY'],
    why: 'The order is FROM, WHERE, GROUP BY, HAVING, SELECT, ORDER BY. That is why WHERE usually cannot use a name you gave in SELECT.',
    source:
      'https://github.com/learning-zone/sql-basics#q-what-is-the-logical-order-of-sql-clause-execution',
  },
  {
    topic: 'design',
    question:
      'Jobs arrive faster than your workers can finish them. What is back pressure?',
    right: 'Limiting the queue and telling clients to try later',
    wrong: [
      'Adding jobs to the front of the queue',
      'Running every job twice',
      'Letting the queue grow without limit',
    ],
    why: 'An endless queue only fails later, and worse. A clear "busy, try again" keeps the system fast for the work it accepted.',
    source: 'https://github.com/donnemartin/system-design-primer#back-pressure',
  },
  // Day 22
  {
    topic: 'backend',
    question: 'What is refactoring?',
    right: 'Improving the structure without changing what the code does',
    wrong: [
      'Rewriting the system in a newer language',
      'Fixing bugs found by users',
      'Adding features while cleaning up',
    ],
    why: 'Behaviour stays the same, so tests should pass before and after. Mixing it with new features makes mistakes hard to find.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#refactoring',
  },
  {
    topic: 'code',
    question:
      'A library goes from 2.4.1 to 3.0.0. What does semantic versioning tell you?',
    right: 'Something may break, so read the notes first',
    wrong: [
      'Only bugs were fixed',
      'There are new features, and everything you use still works',
      'It is a test version',
    ],
    why: 'Major.minor.patch: major for breaking changes, minor for new features, patch for fixes.',
    source:
      'https://github.com/learning-zone/nodejs-basics#q-what-is-semantic-versioning-in-nodejs',
  },
  {
    topic: 'databases',
    question:
      'Your query has an index, but the plan shows a full scan for WHERE LOWER(email) = ... Why?',
    right: 'The index stores email, not LOWER(email)',
    wrong: [
      'Indexes only work on numbers and dates, not on text',
      'The table has too few columns',
      'Equality can never use an index',
    ],
    why: 'The function changes the value, so the order of the index no longer helps. Index the expression, or store the value in lower case.',
    source:
      'https://github.com/learning-zone/sql-basics#q-what-is-the-difference-between-an-index-seek-and-an-index-scan',
  },
  // Day 23
  {
    topic: 'backend',
    question: 'Which change to a public API breaks existing clients?',
    right: 'Renaming a field in the response',
    wrong: [
      'Adding a new optional parameter',
      'Adding a new endpoint',
      'Adding a new field to the response',
    ],
    why: 'Clients still look for the old name. Additions are usually safe; removing or renaming needs a new version or a time when both work.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#api-versioning',
  },
  {
    topic: 'design',
    question: 'Why do live video calls often use UDP instead of TCP?',
    right: 'A late packet is worth less than no packet',
    wrong: [
      'UDP never loses packets',
      'UDP encrypts the video',
      'UDP guarantees that packets arrive in the right order',
    ],
    why: 'TCP waits to resend what was lost, and the call would freeze. With UDP you skip a moment and go on.',
    source:
      'https://github.com/donnemartin/system-design-primer#user-datagram-protocol-udp',
  },
  {
    topic: 'databases',
    question: 'What does ON DELETE CASCADE on a foreign key do?',
    right: 'Deleting the parent also deletes its child rows',
    wrong: [
      'Deleting the last child also deletes its parent',
      'Deleting the parent is refused',
      'The children get NULL instead',
    ],
    why: 'It is handy for order lines, and dangerous for data you wanted to keep. Refusing is RESTRICT, and NULL is SET NULL.',
    source:
      'https://github.com/learning-zone/sql-basics#q-what-are-cascade-rules-on-delete--on-update-in-sql-server',
  },
  // Day 24
  {
    topic: 'backend',
    question: 'When is a cache useless or even dangerous?',
    right: 'When the data changes often and must always be correct',
    wrong: [
      'When the data is read far more than written',
      'When computing the result is slow',
      'When many users ask for the same thing at the same time',
    ],
    why: 'An old price or account balance can be worse than a slow one. A cache pays off when reads are many and a little delay is fine.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#no-cache',
  },
  {
    topic: 'code',
    question: 'What does the test pyramid recommend?',
    right: 'Many unit tests, and few end-to-end tests',
    wrong: [
      'Many end-to-end tests, because they are closest to real users',
      'The same number of each kind',
      'Only tests written by testers',
    ],
    why: 'Unit tests are fast and show exactly what broke. End-to-end tests are slow, but prove that the parts work together.',
    source:
      'https://github.com/learning-zone/nodejs-basics#q-what-is-a-test-pyramid',
  },
  {
    topic: 'design',
    question: 'What is a key-value store like Redis best at?',
    right: 'Fast lookups when you know the key',
    wrong: [
      'Searching by any field',
      'Joining several kinds of data',
      'Reports over all the data',
    ],
    why: 'It works like a huge hash table. Sessions, counters and caches fit well; rich queries do not.',
    source:
      'https://github.com/donnemartin/system-design-primer#key-value-store',
  },
  // Day 25
  {
    topic: 'backend',
    question: 'What is the idea behind CQRS?',
    right: 'Use separate models for reading and for writing',
    wrong: [
      'Send every query to two databases',
      'Cache the result of every command',
      'Write all queries as stored procedures',
    ],
    why: 'Reads and writes often need different shapes and scale differently. The price is more parts, and the read side can lag behind.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#cqrs',
  },
  {
    topic: 'databases',
    question:
      'A table stores which student takes which course. What is a good primary key?',
    right: 'student_id and course_id together',
    wrong: ['student_id alone', 'course_id alone', 'The date they signed up'],
    why: 'A composite key uses several columns. Here the pair is unique, so the database also stops the same sign-up happening twice.',
    source:
      'https://github.com/learning-zone/sql-basics#q-what-is-a-composite-key',
  },
  {
    topic: 'design',
    question:
      'You design a URL shortener with codes of 7 characters from a-z, A-Z and 0-9. About how many codes are there?',
    right: '3.5 trillion',
    wrong: ['3.5 million', '78 billion', '434'],
    why: 'There are 62 possible characters, so 62^7 is about 3.5 trillion. 62 × 7 = 434 is the classic mistake.',
    source:
      'https://github.com/donnemartin/system-design-primer#design-pastebincom-or-bitly',
  },
  // Day 26
  {
    topic: 'backend',
    question: 'What is the main benefit of a blue/green deployment?',
    right: 'You can switch traffic back quickly if the new version fails',
    wrong: [
      'It needs only one server',
      'Database changes undo themselves',
      'Users test the new version for you before it is finished',
    ],
    why: 'Two environments run side by side, and you move traffic between them. The database is the hard part: both versions must work with it.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#bluegreen-deployment',
  },
  {
    topic: 'code',
    question:
      'Data arrives from an outside API. How should typed code treat it?',
    right: 'As unknown, until its shape has been checked',
    wrong: [
      'As the type you expect, because the API documentation says so',
      'As text, in all cases',
      'As a type that turns checks off',
    ],
    why: 'Types are gone when the program runs, so they cannot check outside data. In TypeScript, unknown forces a check and any skips it.',
    source:
      'https://github.com/learning-zone/typescript-basics#q-what-is-the-unknown-type-and-how-does-it-differ-from-any',
  },
  {
    topic: 'databases',
    question: 'You added ten indexes to a table. What gets slower?',
    right: 'Inserts, updates and deletes',
    wrong: [
      'Reading by primary key',
      'Opening a connection',
      'Counting the columns',
    ],
    why: 'Every write must also update the indexes. An index is a trade: faster reads for slower writes and more space.',
    source:
      'https://github.com/learning-zone/sql-basics#q-what-are-the-reasons-for-poor-query-performance',
  },
  // Day 27
  {
    topic: 'backend',
    question: 'Why should you not design your own encryption?',
    right: 'Weaknesses are hard to see, and yours has not been widely tested',
    wrong: [
      'Using your own algorithm is against the law in most countries',
      'Your own code would always be too slow',
      'Browsers refuse to run it',
    ],
    why: 'Anyone can make a lock they cannot open themselves. Known algorithms have survived years of attacks by experts.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#dont-invent-cryptography',
  },
  {
    topic: 'design',
    question:
      "Building everyone's timeline when a post is written is fast to read. When does it become a problem?",
    right: 'When an author has millions of followers',
    wrong: [
      'When a user follows nobody',
      'When posts are very short',
      'When most users read far more often than they write',
    ],
    why: 'One post would mean millions of writes. Such posts are usually added when the timeline is read instead.',
    source:
      'https://github.com/donnemartin/system-design-primer#design-the-twitter-timeline-and-search-or-facebook-feed-and-search',
  },
  {
    topic: 'databases',
    question:
      'The database ended your transaction because of a deadlock. What should the application do?',
    right: 'Run the whole transaction again',
    wrong: [
      'Continue from the statement that failed',
      'Ignore it, the data was saved',
      'Restart the database',
    ],
    why: 'The database picks one transaction to roll back so the other can finish. Nothing of yours was saved, and a retry normally works.',
    source:
      'https://github.com/learning-zone/sql-basics#q-what-is-a-deadlock-in-sql-server-and-how-do-you-handle-it',
  },
  // Day 28
  {
    topic: 'code',
    question:
      'A request is loading, failed with an error, or done with data. What models this best?',
    right: 'One type per state, with a field that says which',
    wrong: [
      'Three separate true/false flags',
      'One object in which every field is optional, so it fits all cases',
      "A text with the state's name only",
    ],
    why: 'With flags you can be loading and failed at the same time. Separate states make the impossible impossible. TypeScript calls this a discriminated union.',
    source:
      'https://github.com/learning-zone/typescript-basics#q-what-are-discriminated-union-types-in-typescript',
  },
  {
    topic: 'backend',
    question: 'What is starvation in a concurrent system?',
    right: 'A task never gets the resource because others always go first',
    wrong: [
      'A process slowly runs out of memory until the system stops it',
      'Two tasks wait for each other forever',
      'A queue that is always empty',
    ],
    why: 'For example, low-priority jobs never run because high-priority ones keep coming. Fair queues or raising priority with age solve it.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#process-starvation',
  },
  {
    topic: 'design',
    question:
      'Your web crawler keeps visiting the same pages in circles. What does it need?',
    right: 'A record of the pages it has already seen',
    wrong: [
      'A faster connection',
      'More servers to crawl with',
      'A larger queue',
    ],
    why: 'The web is full of loops. Keep the seen links, for example as hashes, and compare content too, because one page can have many addresses.',
    source:
      'https://github.com/donnemartin/system-design-primer#design-a-web-crawler',
  },
  // Day 29
  {
    topic: 'databases',
    question: 'Why do backends use a database connection pool?',
    right: 'To reuse open connections instead of opening one per request',
    wrong: [
      'To cache the results of queries',
      'To split the data over several databases, so each one is smaller',
      'To run one query on many servers',
    ],
    why: 'Opening a connection is slow, and a database can only hold so many. A pool keeps a few open and shares them.',
    source:
      'https://github.com/learning-zone/nodejs-basics#q-how-to-use-connection-pooling-to-improve-database-performance-in-nodejs',
  },
  {
    topic: 'backend',
    question: 'Why are concurrency bugs so hard to test for?',
    right: 'They depend on timing, so they do not appear on every run',
    wrong: [
      'Test tools can only use one thread',
      'They only happen on computers with many processor cores',
      'They always crash the test runner',
    ],
    why: 'A test can pass a thousand times and fail in production. Keep shared state small, and test the logic apart from the threads.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#testing-concurrency',
  },
  {
    topic: 'code',
    question: 'What do generics give you?',
    right: 'Code that works for many types and keeps track of which one',
    wrong: [
      'Code that runs faster for every type',
      'Variables that may change their type at any time while the program runs',
      'Functions that need no parameters',
    ],
    why: 'A list of T returns a T. Without generics you would copy the code for each type, or lose the type information.',
    source:
      'https://github.com/learning-zone/typescript-basics#q-explain-generics-in-typescript',
  },
  // Day 30
  {
    topic: 'design',
    question:
      'Your cache holds 20% of the items but answers 80% of the requests. Why is that possible?',
    right: 'A few items get most of the requests',
    wrong: [
      'The cache compresses the items',
      'The other items do not exist',
      'The cache makes smaller copies of all the other items',
    ],
    why: 'Access is rarely even. That is why a small cache with a rule like "remove the least recently used" works so well.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#sizing-a-cache',
  },
  {
    topic: 'databases',
    question: 'How can a database recover committed changes after a crash?',
    right: 'It writes each change to a log before the data files',
    wrong: [
      'It takes a full backup of all data files after every single query',
      'It keeps all changes in memory',
      'It asks the clients to send them again',
    ],
    why: 'This is a write-ahead log. After a crash the database replays it, so committed work is not lost.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#implement-transactions',
  },
  {
    topic: 'backend',
    question:
      'Which of these is one of the "fallacies of distributed computing"?',
    right: 'The network is reliable',
    wrong: [
      'Clocks on different machines can differ',
      'Messages can arrive twice',
      'A request can time out',
    ],
    why: 'The fallacies are false things we like to believe, like zero latency and a secure network. The other three options are true.',
    source:
      'https://github.com/arialdomartini/Back-End-Developer-Interview-Questions#fallacies-of-distributed-computing',
  },
];
