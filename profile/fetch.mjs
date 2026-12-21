import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const QUERY = `query ($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) {
    followers { totalCount }
    repositories(ownerAffiliations: OWNER, isFork: false, first: 100) {
      totalCount
      nodes {
        name
        stargazerCount
        primaryLanguage { name }
        languages(first: 12, orderBy: { field: SIZE, direction: DESC }) {
          edges { size node { name } }
        }
      }
    }
    contributionsCollection(from: $from, to: $to) {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
  }
}`;

// days: [{ date: 'YYYY-MM-DD', count }] in date order.
export function computeStreaks(days) {
  let longest = { days: 0, start: null, end: null };
  let run = 0;
  let runStart = null;
  for (const d of days) {
    if (d.count > 0) {
      if (!run) runStart = d.date;
      run++;
      if (run > longest.days) longest = { days: run, start: runStart, end: d.date };
    } else {
      run = 0;
    }
  }
  let i = days.length - 1;
  if (i >= 0 && days[i].count === 0) i--; // today may not be over yet
  let current = { days: 0, start: null, end: null };
  while (i >= 0 && days[i].count > 0) {
    current = { days: current.days + 1, start: days[i].date, end: current.end ?? days[i].date };
    i--;
  }
  return { current, longest };
}

// Turns the GraphQL `user` node into profile/data/github.json.
export function shapeData(login, user) {
  const repos = user.repositories.nodes;
  const bySize = new Map();
  for (const r of repos) {
    for (const e of r.languages.edges) bySize.set(e.node.name, (bySize.get(e.node.name) ?? 0) + e.size);
  }
  const cc = user.contributionsCollection;
  const weeks = cc.contributionCalendar.weeks.map((w) =>
    w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount })),
  );
  return {
    fetchedAt: new Date().toISOString(),
    login,
    followers: user.followers.totalCount,
    repoCount: user.repositories.totalCount,
    stars: repos.reduce((n, r) => n + r.stargazerCount, 0),
    commits: cc.totalCommitContributions,
    pullRequests: cc.totalPullRequestContributions,
    issues: cc.totalIssueContributions,
    totalContributions: cc.contributionCalendar.totalContributions,
    languages: [...bySize].map(([name, size]) => ({ name, size })).sort((a, b) => b.size - a.size),
    repos: repos.map((r) => ({ name: r.name, stars: r.stargazerCount, language: r.primaryLanguage?.name ?? null })),
    calendar: { weeks },
    streaks: computeStreaks(weeks.flat()),
  };
}

async function main() {
  const cfg = JSON.parse(await readFile(path.join(HERE, 'config.json'), 'utf8'));
  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    console.log('No GITHUB_TOKEN set — skipping the fetch. Cards will use sample data.');
    return;
  }
  const to = new Date();
  const from = new Date(to.getTime() - 365 * 864e5);
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      authorization: `bearer ${token}`,
      'content-type': 'application/json',
      'user-agent': `${cfg.username}-profile-cards`,
    },
    body: JSON.stringify({
      query: QUERY,
      variables: { login: cfg.username, from: from.toISOString(), to: to.toISOString() },
    }),
  });
  if (!res.ok) throw new Error(`GitHub GraphQL responded ${res.status}`);
  const json = await res.json();
  if (json.errors) throw new Error(`GitHub GraphQL errors: ${JSON.stringify(json.errors)}`);
  if (!json.data?.user) throw new Error(`No GitHub user "${cfg.username}"`);
  const out = shapeData(cfg.username, json.data.user);
  await mkdir(path.join(HERE, 'data'), { recursive: true });
  await writeFile(path.join(HERE, 'data', 'github.json'), JSON.stringify(out, null, 2) + '\n');
  console.log(`Fetched ${out.repoCount} repos, ${out.totalContributions} contributions → profile/data/github.json`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
