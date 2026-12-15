import "server-only";
import { cacheLife } from "next/cache";
import {
  isModelOpenWeight,
  labOriginRegion,
  modelDisplayName,
  modelLab,
  normalizeModelId,
} from "./model-identity";

const API_BASE_URL = "https://tokenaires.cc/api/v1";
const PAGE_LIMIT = 1000;
const REQUEST_CONCURRENCY = 8;
const CACHE_SECONDS = 600;

const SOURCES = [
  ["claude-code", "Claude Code"],
  ["codex", "Codex"],
  ["gemini-cli", "Gemini CLI"],
  ["antigravity", "Antigravity"],
  ["opencode", "OpenCode"],
  ["kimi-code", "Kimi Code"],
  ["qwen-code", "Qwen Code"],
  ["copilot-cli", "Copilot CLI"],
  ["cline", "Cline"],
  ["roo-code", "Roo Code"],
  ["kilo-code", "Kilo Code"],
  ["zcode", "ZCode"],
  ["zed", "Zed"],
  ["devin", "Devin"],
  ["deepseek-harness", "DeepSeek Harness"],
] as const;

type Source = (typeof SOURCES)[number][0];
type BoardEntry = {
  tokens: number;
  user: {
    handle: string;
    name?: string | null;
    avatarUrl?: string | null;
  };
};
type BoardPage = {
  entries: BoardEntry[];
  page: number;
  pageSize: number;
  totalEntries: number;
};
type Profile = {
  activeDays?: number;
  byModel: { model: string; tokens: number }[];
  totals: { total: number };
};
type ModelStats = {
  lab: string;
  name: string;
  tokens: number;
  users: Set<string>;
  userTokens: Map<string, number>;
};
export type UsageRow = {
  name: string;
  tokens: number;
  share: number;
  users: number;
  rank?: number;
  handle?: string;
  avatarUrl?: string | null;
};
export type ThroughputRow = {
  name: string;
  handle: string;
  avatarUrl: string | null;
  tokensPerDay: number;
  totalTokens: number;
  activeDays: number;
};

export type UsageData = {
  harnesses: UsageRow[];
  models: UsageRow[];
  labs: UsageRow[];
  regions: UsageRow[];
  weights: UsageRow[];
  providerModels: Record<string, UsageRow[]>;
  modelUsers: Record<string, UsageRow[]>;
  providerUsers: Record<string, UsageRow[]>;
  throughput: ThroughputRow[];
  totalTokens: number;
  activeUsers: number;
  observedTokens: number;
  profileTokens: number;
  generatedAt: string;
  nextRefreshAt: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isBoardPage(value: unknown): value is BoardPage {
  if (
    !isRecord(value) ||
    !Array.isArray(value.entries) ||
    !Number.isInteger(value.page) ||
    !Number.isInteger(value.pageSize) ||
    !Number.isInteger(value.totalEntries) ||
    typeof value.page !== "number" ||
    typeof value.pageSize !== "number" ||
    typeof value.totalEntries !== "number" ||
    value.pageSize < 1 ||
    value.totalEntries < 0
  ) {
    return false;
  }

  return value.entries.every(
    (entry: unknown) =>
      isRecord(entry) &&
      isNonNegativeNumber(entry.tokens) &&
      isRecord(entry.user) &&
      typeof entry.user.handle === "string",
  );
}

function isProfile(value: unknown): value is Profile {
  if (
    !isRecord(value) ||
    !isRecord(value.totals) ||
    !isNonNegativeNumber(value.totals.total) ||
    !Array.isArray(value.byModel)
  ) {
    return false;
  }

  return (
    value.byModel.every(
      (item: unknown) =>
        isRecord(item) &&
        typeof item.model === "string" &&
        item.model.length > 0 &&
        isNonNegativeNumber(item.tokens),
    ) &&
    (value.activeDays === undefined ||
      (typeof value.activeDays === "number" &&
        Number.isInteger(value.activeDays) &&
        value.activeDays >= 0))
  );
}

async function getJson<T>(
  path: string,
  params: Record<string, string | number>,
  isPayload: (value: unknown) => value is T,
): Promise<T> {
  const url = new URL(`${API_BASE_URL}${path}`);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, String(value));
  }

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await fetch(url, {
      cache: "force-cache",
      next: { revalidate: CACHE_SECONDS },
      signal: AbortSignal.timeout(20_000),
    });

    if (response.ok) {
      const payload: unknown = await response.json();
      if (!isPayload(payload)) {
        throw new Error(`The server returned an invalid response for ${url.pathname}.`);
      }
      return payload;
    }

    if (response.status === 429 && attempt < 3) {
      const retryAfter = Number(response.headers.get("retry-after"));
      const delayMs =
        Number.isFinite(retryAfter) && retryAfter > 0
          ? retryAfter * 1000
          : 1000 * 2 ** attempt;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      continue;
    }

    const details = await response.text();
    throw new Error(
      `Request failed (${response.status}) for ${url.pathname}${url.search}: ${details}`,
    );
  }

  throw new Error(`Request kept getting rate limited: ${url.pathname}${url.search}`);
}

async function fetchBoardPage(
  source: Source | "all",
  page: number,
): Promise<BoardPage> {
  const board = await getJson(
    "/boards",
    { period: "all", source, page },
    isBoardPage,
  );
  if (board.page !== page) {
    throw new Error(`The server returned the wrong board page for page ${page}.`);
  }
  return board;
}

async function fetchAllBoard(
  source: Source | "all" = "all",
): Promise<BoardEntry[]> {
  const firstPage = await fetchBoardPage(source, 1);
  const pageCount = Math.ceil(firstPage.totalEntries / firstPage.pageSize);
  if (pageCount > PAGE_LIMIT) {
    throw new Error(`The ${source} board exceeds the server's ${PAGE_LIMIT}-page limit.`);
  }

  const remaining: BoardPage[] = [];
  for (let page = 2; page <= pageCount; page += 1) {
    remaining.push(await fetchBoardPage(source, page));
  }
  return [firstPage, ...remaining].flatMap((page) => page.entries);
}

async function fetchProfile(handle: string): Promise<Profile> {
  return getJson(`/users/${encodeURIComponent(handle)}`, {}, isProfile);
}

async function mapWithConcurrency<Input, Output>(
  items: readonly Input[],
  limit: number,
  callback: (item: Input) => Promise<Output>,
): Promise<Output[]> {
  const results = new Array<Output>(items.length);
  let nextIndex = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (nextIndex < items.length) {
        const index = nextIndex++;
        results[index] = await callback(items[index]!);
      }
    }),
  );
  return results;
}

export async function getUsageData(): Promise<UsageData> {
  "use cache";
  cacheLife({
    stale: CACHE_SECONDS,
    revalidate: CACHE_SECONDS,
    expire: CACHE_SECONDS * 6,
  });

  const harnesses = await mapWithConcurrency(
    SOURCES,
    REQUEST_CONCURRENCY,
    async ([source, name]) => {
      const entries = await fetchAllBoard(source);
      return {
        source,
        handles: entries.map((entry) => entry.user.handle),
        name,
        tokens: entries.reduce((sum, entry) => sum + entry.tokens, 0),
        users: entries.length,
        entries,
      };
    },
  );
  const activeUsers = new Set(harnesses.flatMap((harness) => harness.handles)).size;

  const allTimeEntries = await fetchAllBoard();
  const userInfoMap = new Map<
    string,
    { handle: string; name: string; avatarUrl: string | null }
  >();

  for (const entry of allTimeEntries) {
    userInfoMap.set(entry.user.handle, {
      handle: entry.user.handle,
      name: entry.user.name?.trim() || entry.user.handle,
      avatarUrl: entry.user.avatarUrl ?? null,
    });
  }

  for (const harness of harnesses) {
    for (const entry of harness.entries) {
      if (!userInfoMap.has(entry.user.handle)) {
        userInfoMap.set(entry.user.handle, {
          handle: entry.user.handle,
          name: entry.user.name?.trim() || entry.user.handle,
          avatarUrl: entry.user.avatarUrl ?? null,
        });
      }
    }
  }

  const handles = [...new Set(allTimeEntries.map((entry) => entry.user.handle))];
  const profiles = await mapWithConcurrency(handles, REQUEST_CONCURRENCY, async (handle) => ({
    handle,
    profile: await fetchProfile(handle),
  }));

  const models = new Map<string, ModelStats>();
  let observedTokens = 0;
  let profileTokens = 0;

  for (const { handle, profile } of profiles) {
    profileTokens += profile.totals.total;
    const userModels = new Map<
      string,
      { lab: string; name: string; tokens: number }
    >();

    for (const item of profile.byModel) {
      const id = normalizeModelId(item.model);
      const existing = userModels.get(id);
      const lab = modelLab(id, item.model);
      userModels.set(id, {
        lab: existing?.lab === "Unattributed" ? lab : existing?.lab ?? lab,
        name: modelDisplayName(id),
        tokens: (existing?.tokens ?? 0) + item.tokens,
      });
      observedTokens += item.tokens;
    }

    for (const [id, userModel] of userModels) {
      const existing = models.get(id);
      const users = new Set(existing ? existing.users : []);
      users.add(handle);
      const userTokens = new Map(existing ? existing.userTokens : []);
      userTokens.set(handle, (userTokens.get(handle) ?? 0) + userModel.tokens);
      models.set(id, {
        lab:
          existing?.lab === "Unattributed"
            ? userModel.lab
            : existing?.lab ?? userModel.lab,
        name: userModel.name,
        tokens: (existing?.tokens ?? 0) + userModel.tokens,
        users,
        userTokens,
      });
    }
  }

  const totalTokens = harnesses.reduce((sum, harness) => sum + harness.tokens, 0);
  const toRow = (
    name: string,
    tokens: number,
    users: number,
    total: number,
  ): UsageRow => ({
    name,
    tokens,
    share: total ? (tokens / total) * 100 : 0,
    users,
  });

  const harnessRows = harnesses
    .filter(({ tokens }) => tokens > 0)
    .sort((a, b) => b.tokens - a.tokens)
    .map((harness) => toRow(harness.name, harness.tokens, harness.users, totalTokens));

  const modelRows = [...models.values()]
    .sort((a, b) => b.tokens - a.tokens)
    .map((model) =>
      toRow(model.name, model.tokens, model.users.size, observedTokens),
    );

  const labs = new Map<string, { tokens: number; users: Set<string> }>();
  for (const model of models.values()) {
    const lab = labs.get(model.lab) ?? { tokens: 0, users: new Set<string>() };
    lab.tokens += model.tokens;
    for (const user of model.users) lab.users.add(user);
    labs.set(model.lab, lab);
  }

  const labRows = [...labs]
    .sort(([, a], [, b]) => b.tokens - a.tokens)
    .map(([name, lab]) => toRow(name, lab.tokens, lab.users.size, observedTokens));

  const regionsMap = new Map<string, { tokens: number; users: Set<string> }>([
    ["American", { tokens: 0, users: new Set<string>() }],
    ["Chinese", { tokens: 0, users: new Set<string>() }],
    ["Other", { tokens: 0, users: new Set<string>() }],
  ]);
  for (const model of models.values()) {
    const region = labOriginRegion(model.lab);
    const item = regionsMap.get(region) ?? { tokens: 0, users: new Set<string>() };
    item.tokens += model.tokens;
    for (const u of model.users) item.users.add(u);
    regionsMap.set(region, item);
  }
  const regionRows = [...regionsMap]
    .filter(([, r]) => r.tokens > 0)
    .sort(([, a], [, b]) => b.tokens - a.tokens)
    .map(([name, r]) => toRow(name, r.tokens, r.users.size, observedTokens));

  const weightsMap = new Map<string, { tokens: number; users: Set<string> }>([
    ["Open Weight", { tokens: 0, users: new Set<string>() }],
    ["Closed Weight", { tokens: 0, users: new Set<string>() }],
  ]);
  for (const [id, model] of models) {
    const weightType = isModelOpenWeight(id)
      ? "Open Weight"
      : "Closed Weight";
    const item = weightsMap.get(weightType)!;
    item.tokens += model.tokens;
    for (const u of model.users) item.users.add(u);
  }
  const weightRows = [...weightsMap]
    .filter(([, w]) => w.tokens > 0)
    .sort(([, a], [, b]) => b.tokens - a.tokens)
    .map(([name, w]) => toRow(name, w.tokens, w.users.size, observedTokens));

  const providerModels: Record<string, UsageRow[]> = {};
  for (const [labName, labData] of labs) {
    if (labData.tokens <= 0) continue;
    const labModelEntries = [...models.values()]
      .filter((m) => m.lab === labName)
      .sort((a, b) => b.tokens - a.tokens);
    providerModels[labName] = labModelEntries.map((m) =>
      toRow(m.name, m.tokens, m.users.size, labData.tokens),
    );
  }

  const modelUserTokensByName = new Map<
    string,
    { totalTokens: number; userTokens: Map<string, number> }
  >();
  for (const model of models.values()) {
    const existing = modelUserTokensByName.get(model.name) ?? {
      totalTokens: 0,
      userTokens: new Map<string, number>(),
    };
    existing.totalTokens += model.tokens;
    for (const [user, tokens] of model.userTokens) {
      existing.userTokens.set(user, (existing.userTokens.get(user) ?? 0) + tokens);
    }
    modelUserTokensByName.set(model.name, existing);
  }

  const modelUsers: Record<string, UsageRow[]> = {};
  for (const [modelName, { totalTokens: modelTotal, userTokens }] of modelUserTokensByName) {
    if (modelTotal <= 0) continue;
    const sorted = [...userTokens.entries()]
      .filter(([, tokens]) => tokens > 0)
      .sort(([, a], [, b]) => b - a);
    modelUsers[modelName] = sorted.map(([handle, tokens]) => {
      const info = userInfoMap.get(handle);
      return {
        name: info?.name || handle,
        handle,
        avatarUrl: info?.avatarUrl ?? null,
        tokens,
        share: modelTotal ? (tokens / modelTotal) * 100 : 0,
        users: 1,
      };
    });
  }

  const labUserTokens = new Map<
    string,
    { totalTokens: number; userTokens: Map<string, number> }
  >();
  for (const model of models.values()) {
    const existing = labUserTokens.get(model.lab) ?? {
      totalTokens: 0,
      userTokens: new Map<string, number>(),
    };
    existing.totalTokens += model.tokens;
    for (const [user, tokens] of model.userTokens) {
      existing.userTokens.set(user, (existing.userTokens.get(user) ?? 0) + tokens);
    }
    labUserTokens.set(model.lab, existing);
  }

  const providerUsers: Record<string, UsageRow[]> = {};
  for (const [providerName, { totalTokens: providerTotal, userTokens }] of labUserTokens) {
    if (providerTotal <= 0) continue;
    const sorted = [...userTokens.entries()]
      .filter(([, tokens]) => tokens > 0)
      .sort(([, a], [, b]) => b - a);
    providerUsers[providerName] = sorted.map(([handle, tokens]) => {
      const info = userInfoMap.get(handle);
      return {
        name: info?.name || handle,
        handle,
        avatarUrl: info?.avatarUrl ?? null,
        tokens,
        share: providerTotal ? (tokens / providerTotal) * 100 : 0,
        users: 1,
      };
    });
  }

  const throughput = profiles
    .flatMap(({ handle, profile }) => {
      const activeDays = profile.activeDays ?? 0;
      const totalTokens = profile.totals.total;
      if (activeDays <= 0 || totalTokens <= 0) return [];
      const info = userInfoMap.get(handle);
      return [
        {
          name: info?.name || handle,
          handle,
          avatarUrl: info?.avatarUrl ?? null,
          tokensPerDay: totalTokens / activeDays,
          totalTokens,
          activeDays,
        },
      ];
    })
    .sort((a, b) => b.tokensPerDay - a.tokensPerDay);

  const now = new Date();
  const nextRefresh = new Date(now.getTime() + CACHE_SECONDS * 1000);

  return {
    harnesses: harnessRows,
    models: modelRows,
    labs: labRows,
    regions: regionRows,
    weights: weightRows,
    providerModels,
    modelUsers,
    providerUsers,
    throughput,
    totalTokens,
    activeUsers,
    observedTokens,
    profileTokens,
    generatedAt: now.toISOString(),
    nextRefreshAt: nextRefresh.toISOString(),
  };
}
