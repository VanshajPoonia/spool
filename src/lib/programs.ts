import "server-only";
import { cacheLife } from "next/cache";
import { feedPosts, parseLfxTimeline, pickNews, unescapeHtml, type LfxMilestone, type NewsPost } from "./feeds";
import type { FirstIssue } from "./github";
import { findFirstIssues, firstIssueQueries, firstIssueRepos, pickFirstIssues } from "./first-issues";
import { newestList, orgList } from "./gsoc";
import { programsAnswered, SOON } from "./lives";
import { topicQualifier } from "./topics";
import { isAdult, youngRepos } from "./young";

/*
 * Public program feeds, read on the server and cached.
 * Every value here comes from the source; nothing is filled in by hand.
 */

export type Milestone = { name: string; label: string; date: string };

export type GsocOrg = {
  name: string;
  slug: string;
  tagline: string;
  tech: string[];
  topics: string[];
  categories: string[];
  url: string;
  ideas: string | null;
};

export type Gsoc = {
  year: string;
  phase: string;
  active: boolean;
  milestones: Milestone[];
  /** the year orgs come from: the latest one, or the last with a list until Google names the new ones; null when no list loaded */
  orgYear: string | null;
  orgCount: number;
  orgs: GsocOrg[];
};

export type YC = {
  batch: string;
  deadline: string;
  decisions: string;
  afterDeadline: boolean;
  applyUrl: string;
};

export type Launch = { title: string; tagline: string; url: string; published: string };

export type { LfxMilestone, NewsPost };
export type LfxTerm = { id: string; label: string; url: string; milestones: LfxMilestone[] };

export type Programs = {
  gsoc: Gsoc | null;
  yc: YC | null;
  launches: Launch[];
  lfx: LfxTerm[];
  news: NewsPost[];
  /** YC's open source companies in brief: the newest few, and how many there are and are hiring */
  ycOpen: { total: number; hiring: number; latest: YcCompany[] } | null;
  fetchedAt: string;
};

/* Called once by each cached reader, when it knows how the asking went. */
const keep = (answered: boolean) => (answered ? cacheLife("hours") : cacheLife(SOON));

const UA = { "User-Agent": "Spool (open source dashboard)" };

// A source that hangs gives up after 15 seconds, so one slow site can't stall a page or fail a build.
const get = (url: string, headers: HeadersInit = UA) => fetch(url, { headers, signal: AbortSignal.timeout(15_000) });

type RawProgram = { slug: string; phase: string; is_active: boolean; milestones: { name: string; label: string; datetime: string }[] };

const toMilestones = (p: RawProgram): Milestone[] => p.milestones.map((m) => ({ name: m.name, label: m.label, date: m.datetime }));

/* One year's organisations: empty until Google names them, null when the request fails. */
async function gsocList(year: string): Promise<RawOrg[] | null> {
  try {
    const res = await get(`https://summerofcode.withgoogle.com/api/program/${year}/organizations/`);
    return res.ok ? ((await res.json()) as RawOrg[]) : null;
  } catch {
    return null;
  }
}

export async function getGsoc(): Promise<Gsoc | null> {
  "use cache";
  const gsoc = await readGsoc();
  keep(!!gsoc && orgList(gsoc) !== "failed");
  return gsoc;
}

async function readGsoc(): Promise<Gsoc | null> {
  try {
    const res = await get("https://summerofcode.withgoogle.com/api/program/");
    if (!res.ok) return null;
    const programs = ((await res.json()) as RawProgram[]).sort((a, b) => Number(b.slug) - Number(a.slug));
    const latest = programs[0];
    if (!latest) return null;
    const list = await newestList(programs.map((p) => p.slug), gsocList);
    const orgs = (list?.orgs ?? []).map((o) => ({
      name: o.name,
      slug: o.slug,
      tagline: o.tagline,
      tech: o.tech_tags ?? [],
      topics: o.topic_tags ?? [],
      categories: o.categories ?? [],
      url: `https://summerofcode.withgoogle.com/programs/${list?.year}/organizations/${o.slug}`,
      ideas: o.ideas_link || null,
    }));
    return {
      year: latest.slug,
      phase: latest.phase,
      active: latest.is_active,
      milestones: toMilestones(latest),
      orgYear: list?.year ?? null,
      orgCount: orgs.length,
      orgs,
    };
  } catch {
    return null;
  }
}

export async function getYC(): Promise<YC | null> {
  "use cache";
  const yc = await readYC();
  keep(!!yc);
  return yc;
}

async function readYC(): Promise<YC | null> {
  try {
    const res = await get("https://www.ycombinator.com/apply");
    if (!res.ok) return null;
    const html = unescapeHtml(await res.text());
    const pick = (key: string) => html.match(new RegExp(`"${key}":"([^"]*)"`))?.[1] ?? "";
    const batch = pick("batch_name_long");
    const deadline = pick("deadline");
    if (!batch || !deadline) return null;
    return {
      batch,
      deadline,
      decisions: pick("yes_no_day"),
      afterDeadline: /"is_after_deadline":true/.test(html),
      applyUrl: pick("apply_url") || "https://www.ycombinator.com/apply",
    };
  } catch {
    return null;
  }
}

export async function getLaunches(): Promise<Launch[]> {
  "use cache";
  const launches = await readLaunches();
  keep(!!launches);
  return launches ?? [];
}

async function readLaunches(): Promise<Launch[] | null> {
  try {
    const res = await get("https://www.producthunt.com/feed");
    if (!res.ok) return null;
    const xml = await res.text();
    const entries = xml.split("<entry>").slice(1);
    return entries.slice(0, 30).map((e) => {
      const title = unescapeHtml(e.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "").trim();
      const url = e.match(/<link rel="alternate" type="text\/html" href="([^"]+)"/)?.[1] ?? "";
      const published = e.match(/<published>([^<]+)<\/published>/)?.[1] ?? "";
      const content = unescapeHtml(e.match(/<content[^>]*>([\s\S]*?)<\/content>/)?.[1] ?? "");
      const tagline = content.match(/<p>\s*([\s\S]*?)\s*<\/p>/)?.[1]?.replace(/<[^>]+>/g, "").trim() ?? "";
      return { title, tagline, url, published };
    });
  } catch {
    return null;
  }
}

/* ---------- GSoC organisation browser: every org this year, with links and years in the program ---------- */

export type GsocOrgFull = GsocOrg & {
  logo: string | null;
  website: string | null;
  license: string | null;
  guide: string | null;
  source: string | null;
  chat: string | null;
  mailingList: string | null;
  /** program years this org took part in, from the yearly org lists the API publishes */
  years: string[];
  /** for an org that isn't in the latest program: the last year it took part */
  lastYear?: string;
};

export type GsocBrowser = {
  year: string;
  milestones: Milestone[];
  /** the years with organisations in their list, oldest first */
  yearsCovered: string[];
  /** empty until Google names the latest year's organisations */
  orgs: GsocOrgFull[];
  /** organisations from earlier years that aren't in the latest program, most recent first */
  past: GsocOrgFull[];
  fetchedAt: string;
};

type RawOrg = {
  name: string;
  slug: string;
  logo_url?: string;
  website_url?: string;
  tagline: string;
  license?: string;
  categories?: string[];
  contributor_guidance_url?: string;
  tech_tags?: string[];
  topic_tags?: string[];
  contact_links?: { name: string; value: string }[];
  source_code?: string;
  ideas_link?: string;
};

const httpLink = (v: string | undefined | null) => (v && /^https?:\/\//i.test(v) ? v : null);
const orgKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

export async function getGsocBrowser(): Promise<GsocBrowser | null> {
  "use cache";
  const browser = await readGsocBrowser();
  keep(!!browser);
  return browser;
}

async function readGsocBrowser(): Promise<GsocBrowser | null> {
  try {
    const res = await get("https://summerofcode.withgoogle.com/api/program/");
    if (!res.ok) return null;
    const programs = ((await res.json()) as RawProgram[]).sort((a, b) => Number(a.slug) - Number(b.slug));
    const newest = programs[programs.length - 1];
    if (!newest) return null;
    const latest = newest.slug;
    const lists = await Promise.all(programs.map(async (p) => ({ year: p.slug, orgs: await gsocList(p.slug) })));
    const byYear = new Map(lists.map((l) => [l.year, l.orgs]));
    // Without the newest list, "last in 2026" would be wrong for every org that came back.
    if (!(await newestList([...byYear.keys()].reverse(), async (y) => byYear.get(y) ?? null))) return null;
    const current = byYear.get(latest) ?? [];
    // An org can change its slug between years, so match on slug or on a normalised name.
    const seen = new Map<string, Set<string>>();
    for (const l of lists) {
      if (!l.orgs) continue;
      for (const o of l.orgs) {
        for (const k of [`s:${o.slug}`, `n:${orgKey(o.name)}`]) {
          if (!seen.has(k)) seen.set(k, new Set());
          seen.get(k)!.add(l.year);
        }
      }
    }
    const link = (o: RawOrg, name: string) => httpLink(o.contact_links?.find((c) => c.name === name)?.value);
    const full = (o: RawOrg, year: string): GsocOrgFull => ({
      name: o.name,
      slug: o.slug,
      tagline: o.tagline,
      tech: o.tech_tags ?? [],
      topics: o.topic_tags ?? [],
      categories: o.categories ?? [],
      url: `https://summerofcode.withgoogle.com/programs/${year}/organizations/${o.slug}`,
      ideas: httpLink(o.ideas_link),
      logo: httpLink(o.logo_url),
      website: httpLink(o.website_url),
      license: o.license || null,
      guide: httpLink(o.contributor_guidance_url),
      source: httpLink(o.source_code),
      chat: link(o, "chat"),
      mailingList: link(o, "mailingList"),
      years: [...new Set([...(seen.get(`s:${o.slug}`) ?? []), ...(seen.get(`n:${orgKey(o.name)}`) ?? [])])].sort(),
    });
    const orgs = current.map((o) => full(o, latest));
    // Earlier orgs not in the latest program, each from the last year it took part.
    const taken = new Set(current.flatMap((o) => [`s:${o.slug}`, `n:${orgKey(o.name)}`]));
    const past: GsocOrgFull[] = [];
    for (const l of [...lists].reverse()) {
      if (l.year === latest || !l.orgs) continue;
      for (const o of l.orgs) {
        const keys = [`s:${o.slug}`, `n:${orgKey(o.name)}`];
        if (keys.some((k) => taken.has(k))) continue;
        keys.forEach((k) => taken.add(k));
        past.push({ ...full(o, l.year), lastYear: l.year });
      }
    }
    return {
      year: latest,
      milestones: toMilestones(newest),
      yearsCovered: lists.filter((l) => l.orgs?.length).map((l) => l.year),
      orgs,
      past,
      fetchedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function getPrograms(): Promise<Programs> {
  "use cache";
  const [gsoc, yc, launches, lfx, news, ycAll] = await Promise.all([getGsoc(), getYC(), getLaunches(), getLfxTerms(), getProgramNews(), getYcOpenSource()]);
  keep(programsAnswered({ gsoc, yc, lfx }));
  const ycOpen = ycAll ? { total: ycAll.companies.length, hiring: ycAll.companies.filter((c) => c.hiring).length, latest: ycAll.companies.slice(0, 5) } : null;
  return { gsoc, yc, launches, lfx, news, ycOpen, fetchedAt: new Date().toISOString() };
}

/* ---------- YC's open source companies, from YC's directory via the yc-oss API (rebuilt daily) ---------- */

export type YcCompany = {
  name: string;
  slug: string;
  batch: string;
  status: string;
  website: string | null;
  oneLiner: string;
  teamSize: number | null;
  hiring: boolean;
  /** the company's page in YC's directory */
  ycUrl: string;
  tags: string[];
};

export type YcOpenSource = { companies: YcCompany[]; updated: string | null; fetchedAt: string };

const SEASONS: Record<string, number> = { Winter: 0, Spring: 1, Summer: 2, Fall: 3 };
/** "Summer 2020" as a number that sorts batches in time order. */
export const batchRank = (b: string) => {
  const [season, year] = b.split(" ");
  return Number(year) * 4 + (SEASONS[season] ?? 0);
};

type RawYc = {
  name: string;
  slug: string;
  batch: string;
  status: string;
  website?: string;
  one_liner?: string;
  team_size?: number | null;
  isHiring?: boolean;
  url: string;
  tags?: string[];
};

export async function getYcOpenSource(): Promise<YcOpenSource | null> {
  "use cache";
  const open = await readYcOpenSource();
  keep(!!open);
  return open;
}

async function readYcOpenSource(): Promise<YcOpenSource | null> {
  try {
    const [res, meta] = await Promise.all([
      get("https://yc-oss.github.io/api/tags/open-source.json"),
      get("https://yc-oss.github.io/api/meta.json").catch(() => null),
    ]);
    if (!res.ok) return null;
    const raw = (await res.json()) as RawYc[];
    const updated = meta?.ok ? (((await meta.json()) as { last_updated?: string }).last_updated ?? null) : null;
    const companies = raw
      .map((c) => ({
        name: c.name,
        slug: c.slug,
        batch: c.batch,
        status: c.status,
        website: httpLink(c.website),
        oneLiner: c.one_liner ?? "",
        teamSize: c.team_size ?? null,
        hiring: !!c.isHiring,
        ycUrl: c.url,
        tags: (c.tags ?? []).filter((t) => t !== "Open Source").slice(0, 4),
      }))
      .sort((a, b) => batchRank(b.batch) - batchRank(a.batch) || a.name.localeCompare(b.name));
    return { companies, updated, fetchedAt: new Date().toISOString() };
  } catch {
    return null;
  }
}

/* ---------- LFX Mentorship terms, from the timeline table on each term's page in cncf/mentoring ---------- */

const TERMS = ["01-Mar-May", "02-Jun-Aug", "03-Sep-Nov"];

export async function getLfxTerms(): Promise<LfxTerm[]> {
  "use cache";
  const y = new Date().getFullYear();
  const pages = [y, y + 1].flatMap((year) => TERMS.map((term) => ({ year, term })));
  const terms = await Promise.all(
    pages.map(async ({ year, term }) => {
      const path = `programs/lfx-mentorship/${year}/${term}/README.md`;
      try {
        const res = await get(`https://raw.githubusercontent.com/cncf/mentoring/main/${path}`);
        if (!res.ok) return null;
        const milestones = parseLfxTimeline(await res.text());
        const [n, from, to] = term.split("-");
        return milestones.length ? { id: `${year}-${term}`, label: `${year} Term ${Number(n)}, ${from} to ${to}`, url: `https://github.com/cncf/mentoring/blob/main/${path}`, milestones } : null;
      } catch {
        return null;
      }
    }),
  );
  const out = terms.filter((t) => t !== null);
  keep(out.length > 0);
  return out;
}

/* ---------- program news: the blogs the owner's tracker follows, read the same way ---------- */

const NEWS_FEEDS: { source: string; url: string; only?: RegExp }[] = [
  { source: "Google Open Source", url: "https://opensource.googleblog.com/feeds/posts/default", only: /summer of code|gsoc/i },
  { source: "Outreachy", url: "https://www.outreachy.org/blog/feed/" },
  { source: "CNCF", url: "https://www.cncf.io/feed/", only: /mentorship|lfx|mentee/i },
  { source: "Summer of Bitcoin", url: "https://blog.summerofbitcoin.org/feed.xml" },
];

export async function getProgramNews(): Promise<NewsPost[]> {
  "use cache";
  const since = Date.now() - 180 * 86400000;
  const lists = await Promise.all(
    NEWS_FEEDS.map(async (f) => {
      try {
        const res = await get(f.url);
        if (!res.ok) return null;
        return feedPosts(await res.text())
          .filter((p) => (!f.only || f.only.test(p.title)) && Date.parse(p.published) > since)
          .map((p) => ({ ...p, source: f.source }));
      } catch {
        return null;
      }
    }),
  );
  keep(lists.every((l) => l !== null));
  return pickNews(lists.map((l) => l ?? []));
}

/* ---------- repo discovery (unauthenticated search, cached per topic) ---------- */

export type FoundRepo = {
  full: string;
  description: string;
  stars: number;
  language: string | null;
  created: string;
  url: string;
  topics: string[];
};

type RepoNode = {
  nameWithOwner: string;
  description: string | null;
  url: string;
  stargazerCount: number;
  createdAt: string;
  primaryLanguage: { name: string } | null;
  repositoryTopics: { nodes: { topic: { name: string } }[] };
};

export async function discoverTopic(topic: string, sinceDay: string): Promise<FoundRepo[] | null> {
  "use cache";
  const repos = await readTopic(topic, sinceDay);
  keep(!!repos);
  return repos;
}

async function readTopic(topic: string, sinceDay: string): Promise<FoundRepo[] | null> {
  const q = youngRepos(topicQualifier(topic), sinceDay);
  if (process.env.GITHUB_TOKEN) {
    try {
      const data = await gql<{ search: { nodes: RepoNode[] } }>(
        `query($q: String!) { search(query: $q, type: REPOSITORY, first: 12) { nodes { ... on Repository {
          nameWithOwner description url stargazerCount createdAt primaryLanguage { name } repositoryTopics(first: 20) { nodes { topic { name } } }
        } } } }`,
        { q: `${q} sort:stars-desc` },
      );
      return data.search.nodes
        .filter((r) => r?.nameWithOwner)
        .map((r) => ({
          full: r.nameWithOwner,
          description: r.description ?? "",
          stars: r.stargazerCount,
          language: r.primaryLanguage?.name ?? null,
          created: r.createdAt,
          url: r.url,
          topics: r.repositoryTopics.nodes.map((n) => n.topic.name),
        }))
        .filter((r) => !isAdult(r))
        .slice(0, 8);
    } catch {
      return null;
    }
  }
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=12`;
  const headers: Record<string, string> = { ...UA, Accept: "application/vnd.github+json" };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  try {
    const res = await get(url, headers);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      items: {
        full_name: string;
        description: string | null;
        stargazers_count: number;
        language: string | null;
        created_at: string;
        html_url: string;
        topics?: string[];
      }[];
    };
    return data.items
      .map((r) => ({
        full: r.full_name,
        description: r.description ?? "",
        stars: r.stargazers_count,
        language: r.language,
        created: r.created_at,
        url: r.html_url,
        topics: r.topics ?? [],
      }))
      .filter((r) => !isAdult(r))
      .slice(0, 8);
  } catch {
    return null;
  }
}

export type Discovery = { repos: FoundRepo[]; live: boolean; topics: string[]; fetchedAt: string };

export async function discover(topics: string[]): Promise<Discovery> {
  "use cache";
  const since = new Date(Date.now() - 150 * 86400000).toISOString().slice(0, 10);
  const picked = topics.slice(0, 4);
  const results = await Promise.all(picked.map((t) => discoverTopic(t, since)));
  const seen = new Set<string>();
  const repos: FoundRepo[] = [];
  for (const list of results) {
    for (const r of list ?? []) {
      if (seen.has(r.full)) continue;
      seen.add(r.full);
      repos.push(r);
    }
  }
  repos.sort((a, b) => b.stars - a.stars);
  const live = results.some((r) => r !== null);
  keep(live);
  return {
    repos: repos.slice(0, 10),
    live,
    topics: picked,
    fetchedAt: new Date().toISOString(),
  };
}

/* ---------- good first issues for guests (server search, cached per language) ---------- */

type SearchRepo = { full_name: string; stargazers_count: number; language: string | null };
type SearchIssue = { node_id: string; number: number; title: string; html_url: string; created_at: string; comments: number; repository_url: string };

// Only with the server token. REST search hits GitHub's secondary limit after about 8 quick calls; GraphQL search doesn't.
// `whole` refuses an answer that came back in part, with errors beside the data.
async function gql<T>(query: string, variables: Record<string, string>, whole = false): Promise<T> {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { ...UA, Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`graphql ${res.status}`);
  const json = (await res.json()) as { data?: T; errors?: { message: string }[] };
  if (!json.data || (whole && json.errors?.length)) throw new Error(json.errors?.[0]?.message ?? "graphql returned no data");
  return json.data;
}

/* One public search without a token. GitHub allows ten a minute. */
async function restSearch<T>(path: string): Promise<T[]> {
  const res = await get(`https://api.github.com/search/${path}`, { ...UA, Accept: "application/vnd.github+json" });
  if (!res.ok) throw new Error(`${path.split("?")[0]} search ${res.status}`);
  return ((await res.json()) as { items: T[] }).items;
}

/* The same search without a token: 14 repos, and only issues with no comments, because nobody asked in those. */
async function firstIssuesRest(lang: string, now: number): Promise<FirstIssue[]> {
  const repos = await restSearch<SearchRepo>(`repositories?q=${encodeURIComponent(firstIssueRepos(lang, now))}&sort=updated&order=desc&per_page=14`);
  const info = new Map(repos.map((r) => [r.full_name.toLowerCase(), r]));
  // Two searches at most, so three languages stay inside the ten a minute.
  const queries = firstIssueQueries(repos.map((r) => r.full_name), "0", now).slice(0, 2);
  const found = await Promise.all(queries.map((q) => restSearch<SearchIssue>(`issues?q=${encodeURIComponent(q)}&per_page=30`)));
  return found.flat().flatMap((i) => {
    const r = info.get(i.repository_url.replace("https://api.github.com/repos/", "").toLowerCase());
    if (!r) return [];
    return {
      id: i.node_id,
      number: i.number,
      title: i.title,
      url: i.html_url,
      createdAt: i.created_at,
      comments: { totalCount: i.comments },
      repository: { nameWithOwner: r.full_name, stargazerCount: r.stargazers_count, primaryLanguage: r.language ? { name: r.language } : null },
    };
  });
}

/* Throws on failure, so a refused or partial answer is never cached. */
async function firstIssuesFor(lang: string): Promise<{ issues: FirstIssue[]; at: string }> {
  "use cache";
  // An hour at the very most. The default keeps a quiet site's list for a day, and by then someone has asked.
  cacheLife({ stale: 300, revalidate: 900, expire: 3600 });
  const now = Date.now();
  const at = new Date(now).toISOString();
  if (process.env.GITHUB_TOKEN) {
    try {
      return { issues: await findFirstIssues((query, vars) => gql(query, vars, true), lang, now), at };
    } catch (e) {
      // A token that ran out is refused with a 401, and the public search still works.
      if (!(e instanceof Error && e.message === "graphql 401")) throw e;
    }
  }
  return { issues: await firstIssuesRest(lang, now), at };
}

export type FirstIssues = { issues: FirstIssue[]; live: boolean; fetchedAt: string };

/** `whole` when every language answered. An empty list is only believed then, so a failed search never reads as nothing to list. */
export async function firstIssues(langs: string[]): Promise<FirstIssues & { whole: boolean }> {
  const results = await Promise.all(langs.slice(0, 3).map((l) => firstIssuesFor(l).catch(() => null)));
  const lists = results.filter((r) => r !== null);
  // The oldest check, so the time on screen is true of every issue.
  const at = lists.map((l) => l.at).sort()[0] ?? new Date().toISOString();
  const issues = pickFirstIssues(lists.map((l) => l.issues));
  const whole = lists.length === results.length;
  return { issues, live: whole || issues.length > 0, fetchedAt: at, whole };
}
