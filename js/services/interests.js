/**
 * My Interests: the topic catalogue, the reader's selection (kept on this
 * device), and matching/ranking of stories against it. No network access:
 * candidate stories come from hn.getInterestPool().
 *
 * Matching looks at a story's title (strongest signal), its link's domain and
 * path, and its own text (Ask HN etc.). Keywords match whole words; a keyword
 * starting with "=" is case-sensitive (so "AI" doesn't match "ai" in names).
 */

const KEY = 'feedline:interests';
const VERSION = 1;
const MAX_CUSTOM = 12;

/**
 * @typedef {{ id: string, label: string, query: string, keywords: string[], domains?: string[] }} Topic
 *   query: what to ask Algolia for when looking for more stories on this topic
 */

/** @type {Topic[]} */
export const TOPICS = [
  { id: 'ai', label: 'AI & Machine Learning', query: 'AI',
    keywords: ['=AI', 'artificial intelligence', 'machine learning', '=ML', 'LLM', 'LLMs', 'GPT', 'ChatGPT', 'OpenAI', 'Anthropic', 'Claude', 'Gemini', 'neural network', 'neural networks', 'deep learning', 'transformer', 'transformers', 'diffusion model', 'fine-tuning', 'embeddings', '=RAG', 'DeepMind', '=AGI', 'Llama', 'Mistral', 'inference', 'prompt', 'chatbot', 'AI agent', 'AI agents'],
    domains: ['openai.com', 'anthropic.com', 'deepmind.google', 'huggingface.co'] },
  { id: 'programming', label: 'Programming', query: 'programming',
    keywords: ['programming', 'programmer', 'programmers', 'software engineering', 'compiler', 'compilers', 'algorithm', 'algorithms', 'refactoring', 'debugging', 'debugger', 'code review', 'type system', 'functional programming', 'concurrency', 'data structures', 'git', 'IDE', 'API design', 'testing', 'developer'] },
  { id: 'languages', label: 'Programming Languages', query: 'language',
    keywords: ['Rust', 'Golang', 'Python', 'JavaScript', 'TypeScript', '=Java', 'Kotlin', '=Swift', 'C++', 'C#', 'Haskell', 'OCaml', 'Zig', 'Elixir', 'Erlang', 'Ruby', 'Lisp', 'Clojure', 'Scala', 'Julia', 'Nim', 'Gleam', 'WebAssembly', 'Wasm', 'programming language'] },
  { id: 'webdev', label: 'Web Development', query: 'web',
    keywords: ['CSS', 'HTML', 'React', 'Vue', 'Svelte', 'Next.js', 'Node.js', 'Deno', '=Bun', 'frontend', 'front-end', 'web development', 'web app', 'browser', 'browsers', 'Chrome', 'Firefox', 'Safari', 'HTTP', 'web components', 'htmx'] },
  { id: 'startups', label: 'Startups', query: 'startup',
    keywords: ['startup', 'startups', 'founder', 'founders', '=YC', 'Y Combinator', 'venture capital', '=VC', '=VCs', 'seed round', 'Series A', 'Series B', 'fundraising', 'raises', 'IPO', 'acquisition', 'acquires', 'valuation', 'bootstrapped', 'SaaS', 'unicorn', 'product-market fit'] },
  { id: 'databases', label: 'Databases', query: 'database',
    keywords: ['database', 'databases', 'SQL', 'PostgreSQL', 'Postgres', 'MySQL', 'SQLite', 'MongoDB', 'Redis', 'DuckDB', 'ClickHouse', 'Cassandra', 'CockroachDB', 'NoSQL', 'OLAP', 'OLTP', 'query planner', 'indexes', 'ORM', 'Kafka', 'data warehouse', 'vector database'] },
  { id: 'security', label: 'Cybersecurity', query: 'security',
    keywords: ['security', 'vulnerability', 'vulnerabilities', 'CVE', 'exploit', 'exploits', 'malware', 'ransomware', 'breach', 'hacked', 'hackers', 'phishing', 'zero-day', '0day', 'backdoor', 'infosec', 'pentest', 'supply chain attack', 'spyware', 'cryptography', 'encryption', 'TLS', 'authentication', 'passkeys'],
    domains: ['krebsonsecurity.com', 'bleepingcomputer.com', 'schneier.com', 'therecord.media'] },
  { id: 'privacy', label: 'Privacy', query: 'privacy',
    keywords: ['privacy', 'surveillance', 'tracking', 'GDPR', 'data protection', 'end-to-end encryption', 'E2EE', 'Signal', 'facial recognition', 'data broker', 'data brokers', 'telemetry'],
    domains: ['eff.org'] },
  { id: 'cloud', label: 'Cloud & DevOps', query: 'cloud',
    keywords: ['cloud', '=AWS', 'Azure', 'GCP', 'Google Cloud', 'Kubernetes', 'k8s', 'Docker', 'container', 'containers', 'serverless', 'Terraform', 'DevOps', 'CI/CD', 'Cloudflare', 'outage', '=SRE', 'observability', 'microservices', 'infrastructure', 'self-hosting', 'self-hosted', 'datacenter', 'data center'] },
  { id: 'opensource', label: 'Open Source', query: 'open source',
    keywords: ['open source', 'open-source', '=OSS', 'FOSS', 'GPL', 'AGPL', 'MIT license', 'license', 'maintainer', 'maintainers', 'fork', 'GitHub', 'GitLab'] },
  { id: 'systems', label: 'Linux & Systems', query: 'linux',
    keywords: ['Linux', 'kernel', 'Unix', 'BSD', 'FreeBSD', 'OpenBSD', 'Debian', 'Ubuntu', 'Fedora', 'Arch Linux', 'NixOS', 'systemd', 'macOS', '=Windows', 'operating system', 'filesystem', 'file system', 'shell', 'terminal', 'Vim', 'Neovim', 'Emacs', 'eBPF'] },
  { id: 'hardware', label: 'Hardware & Chips', query: 'chip',
    keywords: ['hardware', 'CPU', 'GPU', 'GPUs', 'chip', 'chips', 'semiconductor', 'semiconductors', 'TSMC', 'Intel', '=AMD', 'Nvidia', '=ARM', 'RISC-V', 'Apple Silicon', 'FPGA', 'Raspberry Pi', 'microcontroller', 'Arduino', 'PCB', 'keyboard', 'soldering'] },
  { id: 'science', label: 'Science', query: 'science',
    keywords: ['science', 'scientists', 'physics', 'biology', 'chemistry', 'neuroscience', 'mathematics', 'math', 'theorem', 'quantum', 'climate', 'evolution', 'genome', 'study finds', 'researchers'],
    domains: ['arxiv.org', 'nature.com', 'science.org', 'quantamagazine.org', 'phys.org', 'newscientist.com'] },
  { id: 'space', label: 'Space', query: 'space',
    keywords: ['NASA', 'SpaceX', 'rocket', 'rockets', 'satellite', 'satellites', 'Mars', '=Moon', 'lunar', 'orbit', 'orbital', 'telescope', 'JWST', 'astronomy', 'astronomers', '=ESA', 'Starship', 'asteroid', 'exoplanet'] },
  { id: 'mobile', label: 'Mobile', query: 'iOS Android',
    keywords: ['iOS', 'Android', 'iPhone', 'iPad', 'mobile app', 'App Store', 'Google Play', 'smartphone', 'smartphones', '=Pixel'] },
  { id: 'design', label: 'Design & UX', query: 'design',
    keywords: ['design', 'designer', '=UX', '=UI', 'typography', 'font', 'fonts', 'typeface', 'Figma', 'accessibility', 'a11y', 'usability', 'interface'] },
  { id: 'business', label: 'Tech Business', query: 'antitrust',
    keywords: ['antitrust', 'regulation', '=FTC', '=DOJ', '=EU', 'European Commission', 'monopoly', 'earnings', 'revenue', 'layoffs', 'tariff', 'tariffs', 'lawsuit', 'acquisition', 'CEO', 'stock'] },
  { id: 'crypto', label: 'Crypto & Web3', query: 'bitcoin',
    keywords: ['Bitcoin', 'Ethereum', 'blockchain', 'crypto', 'cryptocurrency', 'stablecoin', 'Web3', '=NFT', '=NFTs', 'DeFi', 'Solana'] },
  { id: 'gaming', label: 'Games', query: 'game',
    keywords: ['game', 'games', 'gaming', 'Steam', 'Nintendo', 'PlayStation', 'Xbox', 'game engine', 'Godot', '=Unity', 'Unreal', 'emulator', 'emulation', 'roguelike'] },
  { id: 'careers', label: 'Careers & Work', query: 'career',
    keywords: ['career', 'hiring', 'interview', 'interviews', 'remote work', 'salary', 'salaries', 'burnout', 'engineering manager', 'management', 'job market', 'resume', 'productivity', 'work-life'] },
];

const TOPIC_BY_ID = new Map(TOPICS.map((t) => [t.id, t]));

/* ---- Selection (local) ---------------------------------------------------------- */

/** @typedef {{ topics: string[], custom: string[] }} Interests */

/** @returns {Interests} */
export function getInterests() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (parsed?.v === VERSION) {
      return {
        topics: (parsed.topics ?? []).filter((id) => TOPIC_BY_ID.has(id)),
        custom: (parsed.custom ?? []).filter((k) => typeof k === 'string' && k.trim()),
      };
    }
  } catch {
    // unreadable: start fresh
  }
  return { topics: [], custom: [] };
}

/** @param {Interests} interests */
export function setInterests({ topics, custom }) {
  const clean = {
    topics: [...new Set(topics)].filter((id) => TOPIC_BY_ID.has(id)),
    custom: [...new Set(custom.map((k) => k.trim()).filter(Boolean))].slice(0, MAX_CUSTOM),
  };
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: VERSION, ...clean }));
  } catch {
    // private mode: selection lasts for this session
  }
  return clean;
}

export const hasInterests = ({ topics, custom }) => topics.length + custom.length > 0;
export const MAX_CUSTOM_KEYWORDS = MAX_CUSTOM;

/**
 * Selected topics plus custom keywords, as matchable topics.
 * Custom keywords become single-keyword topics labelled as typed.
 * @param {Interests} interests
 * @returns {Topic[]}
 */
export function activeTopics({ topics, custom }) {
  return [
    ...topics.map((id) => TOPIC_BY_ID.get(id)).filter(Boolean),
    ...custom.map((k) => ({ id: `kw:${k.toLowerCase()}`, label: k, query: k, keywords: [k] })),
  ];
}

/* ---- Matching ------------------------------------------------------------------- */

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whole-word matcher: works for "C++", "C#", "Next.js" where \b would not. */
function compile(keywords) {
  const insensitive = keywords.filter((k) => !k.startsWith('=')).map(escape);
  const sensitive = keywords.filter((k) => k.startsWith('=')).map((k) => escape(k.slice(1)));
  const wrap = (list, flags) => (list.length ? new RegExp(`(?<![\\w])(?:${list.join('|')})(?![\\w])`, flags) : null);
  const ci = wrap(insensitive, 'i');
  const cs = wrap(sensitive, '');
  return (text) => Boolean(text && ((ci && ci.test(text)) || (cs && cs.test(text))));
}

const matcherCache = new Map();
function matcherFor(topic) {
  if (!matcherCache.has(topic.id)) matcherCache.set(topic.id, compile(topic.keywords));
  return matcherCache.get(topic.id);
}

function urlParts(url) {
  if (!url) return { host: '', path: '' };
  try {
    const u = new URL(url);
    return { host: u.hostname.replace(/^www\./, ''), path: decodeURIComponent(u.pathname).replace(/[-_/]+/g, ' ') };
  } catch {
    return { host: '', path: '' };
  }
}

const FIELD_WEIGHT = { title: 3, domain: 2, url: 1.5, text: 1 };

/**
 * How well a story matches each topic.
 * @returns {{ topic: Topic, weight: number }[]} strongest first; empty if no match
 */
export function matchStory(story, topics) {
  const { host, path } = urlParts(story.url);
  const text = story.excerpt ?? '';
  const matches = [];
  for (const topic of topics) {
    const test = matcherFor(topic);
    let weight = 0;
    if (test(story.title)) weight = FIELD_WEIGHT.title;
    else if (topic.domains?.some((d) => host === d || host.endsWith(`.${d}`))) weight = FIELD_WEIGHT.domain;
    else if (test(path)) weight = FIELD_WEIGHT.url;
    else if (test(text)) weight = FIELD_WEIGHT.text;
    if (weight) matches.push({ topic, weight });
  }
  return matches.sort((a, b) => b.weight - a.weight);
}

/**
 * Rank stories for the personal feed: relevance to the reader's topics times
 * an HN-style "hotness" (points decaying with age), so fresh, well-discussed
 * stories on their topics come first.
 *
 * @param {object[]} stories  normalized stories
 * @param {Topic[]} topics
 * @returns {{ story: object, topics: Topic[], score: number }[]}
 */
export function rankForInterests(stories, topics, now = Date.now() / 1000) {
  const ranked = [];
  for (const story of stories) {
    if (story.type === 'job') continue;
    const matches = matchStory(story, topics);
    if (!matches.length) continue;
    const relevance = matches.reduce((sum, m) => sum + m.weight, 0);
    const ageHours = Math.max(0, (now - story.time) / 3600);
    const hotness = ((story.score ?? 0) + (story.commentCount ?? 0) * 0.5 + 1) / Math.pow(ageHours + 2, 1.4);
    ranked.push({ story, topics: matches.map((m) => m.topic), score: hotness * (1 + 0.35 * (relevance - 1)) });
  }
  return ranked.sort((a, b) => b.score - a.score);
}
