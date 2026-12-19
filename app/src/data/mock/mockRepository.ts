// Repozytorium na danych przykładowych (src/data/mock/fixtures/*.json – wygenerowane z data/samples/
// przez scripts/build-mock-fixtures.mts). Zachowuje się jak SupabaseRepository: te same filtry i kolejność.

import {
  BILL_DOCUMENT_TYPE,
  DEFAULT_PAGE_SIZE,
  WESZLO_EXCLUDED_TYPES,
  WESZLO_PUBLISHER,
  type ActListQuery,
  type BillListQuery,
  type NewEuActsQuery,
  type Page,
  type ProcessKey,
  type Repository,
  type UpcomingQuery,
} from '../repository';
import { baseArticlePath } from '../../lib/provisions';
import type {
  Act,
  ActReference,
  ActText,
  ActCodeAmendment,
  CodeAmendment,
  CodeArticle,
  CodeExplanation,
  CodeSearchHit,
  CodeListItem,
  CodeToc,
  EuCasePage,
  EuCaseQuery,
  LawAct,
  LawActListItem,
  LawCaseLawPage,
  LawCaseLawQuery,
  LawSearchQuery,
  LawTextResult,
  NotificationLogEntry,
  Process,
  ProcessStage,
  Topic,
  WatchedItems,
  WatchedLawInfo,
} from '../types';
import { fixtures, type Fixtures } from './fixtures';
import { sortAmendments } from './mockAmendments';
import { mockArticle, mockSearch, mockToc } from './mockCodes';
import {
  mockEuCases,
  mockLawAct,
  mockLawCaseLaw,
  mockLawText,
  mockNewEuActs,
  mockSearchLaw,
  watchedLawInfo,
} from './mockLaw';

const byPublishedDesc = (a: Act, b: Act): number =>
  (b.promulgation_date ?? '').localeCompare(a.promulgation_date ?? '') || b.year - a.year || b.position - a.position;

const byChangeDesc = (a: Process, b: Process): number => (b.change_date ?? '').localeCompare(a.change_date ?? '');

const page = <T>(items: T[], q: { limit?: number; offset?: number } | undefined): T[] => {
  const offset = q?.offset ?? 0;
  return items.slice(offset, offset + (q?.limit ?? DEFAULT_PAGE_SIZE));
};

const hasTopic = (topics: readonly string[], topic: string | null | undefined): boolean => !topic || topics.includes(topic);

const hasAnyTopic = (topics: readonly string[], any: readonly string[] | undefined): boolean =>
  !any || any.length === 0 || topics.some((t) => any.includes(t));

/** Dane użytkownika w pamięci (tryb bez serwera). Znika po zamknięciu aplikacji. */
export interface MockUserState {
  topics: { slug: string; created_at: string }[];
  watchedActs: { eli: string; created_at: string }[];
  watchedProcesses: { term: number; number: string; created_at: string }[];
  pushTokens: { token: string; platform: 'android' | 'ios' }[];
  notificationLog: NotificationLogEntry[];
}

export const emptyUserState = (): MockUserState => ({
  topics: [],
  watchedActs: [],
  watchedProcesses: [],
  pushTokens: [],
  notificationLog: [],
});

/**
 * Przykładowa historia powiadomień dla trybu mock – klucze zdarzeń w formacie backendu
 * (notification_events.event_key), dotyczą prawdziwych pozycji z danych przykładowych.
 */
export function sampleNotificationLog(data: Fixtures = fixtures): NotificationLogEntry[] {
  const day = data.meta.fetched_at.slice(0, 10);
  const entry = (id: number, event_key: string, time: string, extra: Partial<NotificationLogEntry> = {}) => ({
    id,
    event_key,
    reason: 'watched',
    topic_slug: null,
    status: 'sent',
    created_at: `${day}T${time}:00Z`,
    ...extra,
  });
  const entries: NotificationLogEntry[] = [];
  const newest = data.acts.filter(isWeszloAct).sort(byPublishedDesc)[0];
  if (newest) {
    const topic = newest.topics[0] ?? null;
    entries.push(
      entry(3, `act_published:${newest.eli}`, '07:15', topic ? { reason: 'topic', topic_slug: topic } : {}),
    );
  }
  const published = data.processes.find((p) => p.eli !== null && p.current_step === 'published');
  if (published) entries.push(entry(2, `process_step:${published.term}/${published.number}:published`, '06:45'));
  const upcoming = data.acts.find((a) => a.publisher === 'DU' && a.entry_into_force !== null && a.entry_into_force > day);
  if (upcoming) {
    entries.push(entry(1, `act_entry:${upcoming.eli}:${upcoming.entry_into_force}`, '05:30', { status: 'no_token' }));
  }
  return entries;
}

const isWeszloAct = (a: Act): boolean =>
  a.publisher === WESZLO_PUBLISHER && !WESZLO_EXCLUDED_TYPES.includes(a.type ?? '');

export class MockRepository implements Repository {
  readonly kind = 'mock' as const;

  constructor(
    private readonly data: Fixtures = fixtures,
    /** Opóźnienie (ms), żeby w trybie mock było widać stany ładowania. */
    private readonly latencyMs = 0,
    private user: MockUserState = emptyUserState(),
  ) {}

  /** Stan użytkownika (testy). */
  get userState(): MockUserState {
    return this.user;
  }

  private async delay<T>(value: T): Promise<T> {
    if (this.latencyMs > 0) await new Promise((r) => setTimeout(r, this.latencyMs));
    return value;
  }

  listTopics(): Promise<Topic[]> {
    return this.delay([...this.data.topics].sort((a, b) => a.sort_order - b.sort_order));
  }

  listActs(q?: ActListQuery): Promise<Act[]> {
    const since = q?.publishedSince;
    const items = this.data.acts
      .filter(isWeszloAct)
      .filter((a) => hasTopic(a.topics, q?.topic))
      .filter((a) => hasAnyTopic(a.topics, q?.anyTopics))
      .filter((a) => !since || (a.promulgation_date !== null && a.promulgation_date >= since))
      .sort(byPublishedDesc);
    return this.delay(page(items, q));
  }

  listUpcomingActs(q: UpcomingQuery): Promise<Act[]> {
    const items = this.data.acts
      .filter(isWeszloAct)
      .filter((a) => hasTopic(a.topics, q.topic))
      .filter(
        (a) =>
          (a.entry_into_force !== null && a.entry_into_force >= q.from && a.entry_into_force <= q.to) ||
          (a.staged_entry_dates.length > 0 &&
            a.promulgation_date !== null &&
            a.promulgation_date >= q.stagedPublishedSince),
      )
      .sort(byPublishedDesc);
    return this.delay(items);
  }

  getAct(eli: string): Promise<Act | null> {
    return this.delay(this.data.acts.find((a) => a.eli === eli) ?? null);
  }

  getActText(eli: string): Promise<ActText | null> {
    return this.delay(this.data.actTexts[eli] ?? null);
  }

  listActReferences(eli: string): Promise<ActReference[]> {
    return this.delay(this.data.actReferences.filter((r) => r.from_eli === eli));
  }

  listProcessesForAct(eli: string): Promise<Process[]> {
    return this.delay(this.data.processes.filter((p) => p.eli === eli).sort(byChangeDesc));
  }

  listBills(q?: BillListQuery): Promise<Process[]> {
    const since = q?.changedSince;
    const items = this.data.processes
      .filter((p) => p.document_type_enum === BILL_DOCUMENT_TYPE)
      .filter((p) => hasTopic(p.topics, q?.topic))
      .filter((p) => hasAnyTopic(p.topics, q?.anyTopics))
      .filter((p) => !since || (p.change_date !== null && new Date(p.change_date) >= new Date(since)))
      .sort(byChangeDesc);
    return this.delay(page(items, q));
  }

  getProcess(term: number, number: string): Promise<Process | null> {
    return this.delay(this.data.processes.find((p) => p.term === term && p.number === number) ?? null);
  }

  listProcessStages(term: number, number: string): Promise<ProcessStage[]> {
    return this.delay(
      this.data.processStages.filter((s) => s.term === term && s.number === number).sort((a, b) => a.ordinal - b.ordinal),
    );
  }

  getActsByElis(elis: readonly string[]): Promise<Act[]> {
    const wanted = new Set(elis);
    return this.delay(this.data.acts.filter((a) => wanted.has(a.eli)));
  }

  getProcessesByKeys(keys: readonly ProcessKey[]): Promise<Process[]> {
    const wanted = new Set(keys.map((k) => `${k.term}/${k.number}`));
    return this.delay(this.data.processes.filter((p) => wanted.has(`${p.term}/${p.number}`)));
  }

  // --- Kodeksy: lista wszystkich, tekst tylko fragmentu Kodeksu pracy (fixtures.codeTexts) ---

  listCodes(): Promise<CodeListItem[]> {
    return this.delay([...this.data.codes].sort((a, b) => a.sort_order - b.sort_order));
  }

  getCodeToc(codeEli: string): Promise<CodeToc | null> {
    const text = this.data.codeTexts[codeEli];
    if (text) return this.delay(mockToc(text));
    const info = this.data.codes.find((c) => c.code_eli === codeEli);
    if (!info) return this.delay(null);
    const { sort_order: _s, article_count: _a, ...code } = info;
    return this.delay({ code, items: [] });
  }

  getCodeArticle(codeEli: string, articlePath: string): Promise<CodeArticle | null> {
    const text = this.data.codeTexts[codeEli];
    if (text) return this.delay(mockArticle(text, articlePath));
    const info = this.data.codes.find((c) => c.code_eli === codeEli);
    if (!info) return this.delay(null);
    const { sort_order: _s, article_count: _a, ...code } = info;
    return this.delay({ code, article: [], future: [], ancestors: [], prev: null, next: null });
  }

  searchCode(codeEli: string, query: string, limit?: number): Promise<CodeSearchHit[]> {
    const text = this.data.codeTexts[codeEli];
    return this.delay(text ? mockSearch(text, query, limit) : []);
  }

  listArticleExplanations(codeEli: string, articlePath: string): Promise<CodeExplanation[]> {
    const base = baseArticlePath(articlePath);
    return this.delay(
      this.data.codeExplanations
        .filter((e) => e.code_eli === codeEli && (e.path === base || e.path.startsWith(`${base}/`)))
        .map(({ code_eli: _c, ...e }) => e)
        .sort((a, b) => b.generated_at.localeCompare(a.generated_at)),
    );
  }

  listCodeAmendments(codeEli: string): Promise<CodeAmendment[]> {
    return this.delay(sortAmendments(this.data.codeAmendments[codeEli] ?? []));
  }

  listAmendmentsByAct(actEli: string): Promise<ActCodeAmendment[]> {
    const out: ActCodeAmendment[] = [];
    for (const [code_eli, list] of Object.entries(this.data.codeAmendments)) {
      for (const a of list) if (a.act_eli === actEli) out.push({ ...a, code_eli });
    }
    return this.delay(out.sort((a, b) => a.code_eli.localeCompare(b.code_eli)));
  }

  // --- Prawo (src/data/mock/mockLaw.ts) ---

  searchLaw(query: LawSearchQuery): Promise<LawActListItem[]> {
    return this.delay(mockSearchLaw(this.data, query));
  }

  getLawAct(eli: string): Promise<LawAct | null> {
    return this.delay(mockLawAct(this.data, eli));
  }

  getLawText(eli: string): Promise<LawTextResult> {
    return this.delay(mockLawText(this.data, eli));
  }

  listLawCaseLaw(eli: string, query?: LawCaseLawQuery): Promise<LawCaseLawPage> {
    return this.delay(mockLawCaseLaw(this.data, eli, query));
  }

  listEuCases(eli: string, query?: EuCaseQuery): Promise<EuCasePage> {
    return this.delay(mockEuCases(this.data, eli, query));
  }

  listNewEuActs(query: NewEuActsQuery): Promise<LawActListItem[]> {
    return this.delay(mockNewEuActs(this.data, query));
  }

  getLawTitles(elis: readonly string[]): Promise<(WatchedLawInfo & { eli: string })[]> {
    const found = [...new Set(elis)].flatMap((eli) => {
      const info = watchedLawInfo(mockLawAct(this.data, eli));
      return info ? [{ eli, ...info }] : [];
    });
    return this.delay(found);
  }

  // --- Dane użytkownika w pamięci; zachowanie jak w bazie (klucze główne, kolejność, klucz obcy procesu). ---

  private now(): string {
    return new Date().toISOString();
  }

  listMyTopics(): Promise<string[]> {
    return this.delay(this.user.topics.map((t) => t.slug));
  }

  setTopicFollowed(slug: string, followed: boolean): Promise<void> {
    if (followed && !this.data.topics.some((t) => t.slug === slug)) {
      return Promise.reject(new Error(`Nieznany temat: ${slug}`));
    }
    const rest = this.user.topics.filter((t) => t.slug !== slug);
    const existing = this.user.topics.find((t) => t.slug === slug);
    this.user.topics = followed ? [...rest, existing ?? { slug, created_at: this.now() }] : rest;
    return this.delay(undefined);
  }

  listWatched(): Promise<WatchedItems> {
    const byNewest = <T extends { created_at: string }>(a: T, b: T) => b.created_at.localeCompare(a.created_at);
    return this.delay({
      acts: [...this.user.watchedActs].sort(byNewest).map((w) => ({
        ...w,
        act: this.data.acts.find((a) => a.eli === w.eli) ?? null,
        law: watchedLawInfo(mockLawAct(this.data, w.eli)),
      })),
      processes: [...this.user.watchedProcesses].sort(byNewest).map((w) => ({
        ...w,
        process: this.data.processes.find((p) => p.term === w.term && p.number === w.number) ?? null,
      })),
    });
  }

  setActWatched(eli: string, watched: boolean): Promise<void> {
    const rest = this.user.watchedActs.filter((w) => w.eli !== eli);
    const existing = this.user.watchedActs.find((w) => w.eli === eli);
    this.user.watchedActs = watched ? [...rest, existing ?? { eli, created_at: this.now() }] : rest;
    return this.delay(undefined);
  }

  setProcessWatched(term: number, number: string, watched: boolean): Promise<void> {
    if (watched && !this.data.processes.some((p) => p.term === term && p.number === number)) {
      // jak klucz obcy user_watched_processes → processes
      return Promise.reject(new Error(`Nie ma projektu ${term}/${number}`));
    }
    const same = (w: { term: number; number: string }) => w.term === term && w.number === number;
    const rest = this.user.watchedProcesses.filter((w) => !same(w));
    const existing = this.user.watchedProcesses.find(same);
    this.user.watchedProcesses = watched ? [...rest, existing ?? { term, number, created_at: this.now() }] : rest;
    return this.delay(undefined);
  }

  registerPushToken(token: string, platform: 'android' | 'ios'): Promise<void> {
    if (!/^Expo(nent)?PushToken\[[^\]]+\]$/.test(token)) return Promise.reject(new Error('nieprawidłowy token Expo'));
    this.user.pushTokens = [...this.user.pushTokens.filter((t) => t.token !== token), { token, platform }];
    return this.delay(undefined);
  }

  unregisterPushToken(token: string | null): Promise<void> {
    this.user.pushTokens = token ? this.user.pushTokens.filter((t) => t.token !== token) : [];
    return this.delay(undefined);
  }

  listNotificationLog(q?: Partial<Page>): Promise<NotificationLogEntry[]> {
    const items = [...this.user.notificationLog].sort(
      (a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id,
    );
    return this.delay(page(items, q));
  }

  deleteMyData(): Promise<void> {
    this.user = emptyUserState();
    return this.delay(undefined);
  }
}
