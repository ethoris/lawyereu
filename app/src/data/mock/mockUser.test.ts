import { describe, expect, it } from 'vitest';

import { parseEventKey } from '../../lib/notificationLog';
import { fixtures } from './fixtures';
import { MockRepository, sampleNotificationLog } from './mockRepository';

describe('MockRepository – dane użytkownika w pamięci', () => {
  it('tematy: dodanie, idempotencja, usunięcie, nieznany temat', async () => {
    const repo = new MockRepository();
    await repo.setTopicFollowed('praca', true);
    await repo.setTopicFollowed('podatki', true);
    await repo.setTopicFollowed('praca', true);
    expect(await repo.listMyTopics()).toEqual(['podatki', 'praca']);
    await repo.setTopicFollowed('podatki', false);
    expect(await repo.listMyTopics()).toEqual(['praca']);
    await expect(repo.setTopicFollowed('nie-ma', true)).rejects.toThrow();
  });

  it('obserwowane: akty (także spoza bazy) i projekty z danymi, od najnowszych', async () => {
    const repo = new MockRepository();
    await repo.setActWatched('DU/2026/1686', true);
    await new Promise((r) => setTimeout(r, 2));
    await repo.setActWatched('DU/1999/1', true);
    await repo.setProcessWatched(10, '258', true);
    const watched = await repo.listWatched();
    expect(watched.acts.map((w) => w.eli)).toEqual(['DU/1999/1', 'DU/2026/1686']);
    expect(watched.acts[0]!.act).toBeNull();
    expect(watched.acts[1]!.act?.title).toContain('ochronie przyrody');
    expect(watched.processes).toHaveLength(1);
    expect(watched.processes[0]!.process?.eli).toBe('DU/2026/1686');

    await repo.setActWatched('DU/1999/1', false);
    await repo.setProcessWatched(10, '258', false);
    const after = await repo.listWatched();
    expect(after.acts.map((w) => w.eli)).toEqual(['DU/2026/1686']);
    expect(after.processes).toEqual([]);
  });

  it('projekt spoza bazy – błąd jak klucz obcy w Postgresie', async () => {
    await expect(new MockRepository().setProcessWatched(10, '999999', true)).rejects.toThrow();
  });

  it('tokeny push: walidacja formatu jak w register_push_token', async () => {
    const repo = new MockRepository();
    await repo.registerPushToken('ExponentPushToken[abc]', 'android');
    await repo.registerPushToken('ExponentPushToken[abc]', 'android');
    expect(repo.userState.pushTokens).toHaveLength(1);
    await expect(repo.registerPushToken('zly', 'ios')).rejects.toThrow();
    await repo.unregisterPushToken('ExponentPushToken[abc]');
    expect(repo.userState.pushTokens).toEqual([]);
  });

  it('usuń moje dane – czyści wszystko', async () => {
    const repo = new MockRepository();
    await repo.setTopicFollowed('praca', true);
    await repo.setActWatched('DU/2026/1686', true);
    await repo.registerPushToken('ExpoPushToken[x]', 'ios');
    await repo.deleteMyData();
    expect(await repo.listMyTopics()).toEqual([]);
    expect(await repo.listWatched()).toEqual({ acts: [], processes: [] });
    expect(repo.userState.pushTokens).toEqual([]);
  });

  it('filtr „którykolwiek z tematów” w aktach i projektach', async () => {
    const repo = new MockRepository();
    const acts = await repo.listActs({ anyTopics: ['praca', 'podatki'], limit: 200 });
    expect(acts.length).toBeGreaterThan(0);
    expect(acts.every((a) => a.topics.includes('praca') || a.topics.includes('podatki'))).toBe(true);
    const bills = await repo.listBills({ anyTopics: ['zdrowie'], limit: 200 });
    expect(bills.every((b) => b.topics.includes('zdrowie'))).toBe(true);
    expect((await repo.listActs({ anyTopics: [], limit: 5 })).length).toBe(5);
  });

  it('pobieranie po kluczach', async () => {
    const repo = new MockRepository();
    expect((await repo.getActsByElis(['DU/2026/1686', 'DU/1999/1'])).map((a) => a.eli)).toEqual(['DU/2026/1686']);
    expect((await repo.getProcessesByKeys([{ term: 10, number: '258' }])).map((p) => p.number)).toEqual(['258']);
  });
});

describe('sampleNotificationLog – przykładowa historia (tryb mock)', () => {
  it('klucze w formacie backendu, wskazują pozycje z danych przykładowych', async () => {
    const log = sampleNotificationLog();
    expect(log.length).toBeGreaterThanOrEqual(2);
    for (const entry of log) {
      const parsed = parseEventKey(entry.event_key);
      expect(parsed).not.toBeNull();
      if (parsed!.target.type === 'act') {
        const eli = parsed!.target.eli;
        expect(fixtures.acts.some((a) => a.eli === eli)).toBe(true);
      } else {
        const { term, number } = parsed!.target;
        expect(fixtures.processes.some((p) => p.term === term && p.number === number)).toBe(true);
      }
    }
    const repo = new MockRepository(fixtures, 0, { ...emptyState(), notificationLog: log });
    const listed = await repo.listNotificationLog({ limit: 2 });
    expect(listed).toHaveLength(2);
    expect(listed[0]!.created_at >= listed[1]!.created_at).toBe(true);
  });
});

function emptyState() {
  return { topics: [], watchedActs: [], watchedProcesses: [], pushTokens: [], notificationLog: [] };
}
