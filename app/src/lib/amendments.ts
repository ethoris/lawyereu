// Zmiany kodeksu po tekście jednolitym (RPC code_amendments): które artykuły zmienia który akt, teksty ramki
// nad artykułem („Zmiana w drodze …”, „Zmiana już obowiązuje …”) i opisy w spisie treści. Bez AI – dane z ISAP
// i z tekstu aktu zmieniającego (rozpoznanie artykułów robi backend).

import type { AmendedArticle, AmendmentOp, CodeAmendment } from '../data/types';
import { entryCountdown } from './countdown';
import { formatDatePl, type IsoDate } from './dates';
import { eliDisplay } from './eli';
import { baseArticlePath, pathToCitation } from './provisions';

/** 'art=22^1/par=1' → '22^1' (numer jak w CodeAmendment.articles[].article). */
export function articleNumberOfPath(path: string): string {
  return baseArticlePath(path).replace(/^art=/, '');
}

/** '22^1' → 'art=22^1' (ścieżka artykułu w kodeksie). */
export function articlePathOfNumber(article: string): string {
  return `art=${article}`;
}

/** '22^1' → 'art. 22¹'. */
export function articleCitation(article: string): string {
  return pathToCitation(articlePathOfNumber(article));
}

export interface ArticleAmendment {
  amendment: CodeAmendment;
  op: AmendmentOp;
}

/** Zmiany dotyczące artykułu (ścieżka artykułu albo jego części), w kolejności listy (wg daty wejścia w życie). */
export function amendmentsOfArticle(list: readonly CodeAmendment[], articlePath: string): ArticleAmendment[] {
  const number = articleNumberOfPath(articlePath);
  const out: ArticleAmendment[] = [];
  for (const amendment of list) {
    const hit = amendment.articles.find((a) => a.article === number);
    if (hit) out.push({ amendment, op: hit.op });
  }
  return out;
}

/** Ścieżka artykułu ('art=22') → operacje wszystkich zmian (do znaczników w spisie treści). */
export function amendedArticleOps(list: readonly CodeAmendment[]): Map<string, AmendmentOp[]> {
  const map = new Map<string, AmendmentOp[]>();
  for (const amendment of list) {
    for (const a of amendment.articles) {
      const path = articlePathOfNumber(a.article);
      map.set(path, [...(map.get(path) ?? []), a.op]);
    }
  }
  return map;
}

/** Znacznik w spisie treści: same uchylenia → „uchylenie”, inaczej „zmiana”. */
export function tocMarker(ops: readonly AmendmentOp[]): { text: string; a11y: string } {
  return ops.length > 0 && ops.every((op) => op === 'repeal')
    ? { text: 'uchylenie', a11y: 'Uchylany aktem ogłoszonym po tekście jednolitym' }
    : { text: 'zmiana', a11y: 'Zmieniany aktem ogłoszonym po tekście jednolitym' };
}

const OP_ORDER: readonly AmendmentOp[] = ['change', 'add', 'repeal'];
const OP_VERB: Readonly<Record<AmendmentOp, string>> = { change: 'zmienia', add: 'dodaje', repeal: 'uchyla' };

export interface AmendedArticleGroup {
  op: AmendmentOp;
  /** „zmienia”, „dodaje”, „uchyla”. */
  verb: string;
  articles: AmendedArticle[];
}

/** Artykuły aktu pogrupowane: zmienia → dodaje → uchyla (w grupie kolejność z tekstu aktu). */
export function groupAmendedArticles(articles: readonly AmendedArticle[]): AmendedArticleGroup[] {
  return OP_ORDER.map((op) => ({ op, verb: OP_VERB[op], articles: articles.filter((a) => a.op === op) })).filter(
    (g) => g.articles.length > 0,
  );
}

/** „zmienia art. 42, 84; dodaje art. 607ya; uchyla art. 99” (pusta lista → ''). */
export function amendedArticlesSummary(articles: readonly AmendedArticle[]): string {
  return groupAmendedArticles(articles)
    .map((g) => `${g.verb} art. ${g.articles.map((a) => articleCitation(a.article).replace(/^art\. /, '')).join(', ')}`)
    .join('; ');
}

/**
 * Czy z listy zmian prowadzić do artykułu: tylko istniejące artykuły (exists – np. obecność w spisie treści),
 * nie dla dodawanych i nie dla numerów rozpoznanych niepewnie.
 */
export function isLinkableArticle(a: AmendedArticle, exists: (articlePath: string) => boolean): boolean {
  return a.op !== 'add' && a.resolved && exists(articlePathOfNumber(a.article));
}

/** Komunikat, gdy nie znamy zmienianych artykułów (status not_found / no_text); null – artykuły rozpoznane. */
export function unresolvedAmendmentText(a: CodeAmendment): string | null {
  if (a.status === 'no_text') return 'Nie mamy jeszcze tekstu tego aktu – zmieniane artykuły sprawdź w akcie zmieniającym.';
  if (a.status === 'not_found' || a.articles.length === 0) {
    return 'Nie rozpoznano zmienianych artykułów – sprawdź tekst aktu.';
  }
  return null;
}

/** 1 nowelizacja, 2 nowelizacje, 5 nowelizacji, 22 nowelizacje. */
export function amendmentsCountLabel(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  const word =
    n === 1 ? 'nowelizacja' : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? 'nowelizacje' : 'nowelizacji';
  return `${n} ${word}`;
}

// ---------------------------------------------------------------------------
// Ramka nad tekstem artykułu
// ---------------------------------------------------------------------------

interface ActSubject {
  /** „ustawa z dnia 8 października 2026 r. o zmianie … (Dz.U. 2026 poz. 1466)”. */
  text: string;
  /** Rodzaj żeński (ustawa) – do odmiany „zmieniła / obowiązująca”. */
  feminine: boolean;
}

/** Akt zmieniający jako podmiot zdania; tytuł bez wielkiej litery na początku („ustawa z dnia …”). */
export function actSubject(title: string, eli: string): ActSubject {
  const t = title.trim().replace(/\s+/g, ' ');
  const address = eliDisplay(eli);
  if (/^ustawa\b/i.test(t)) return { text: `ustawa ${t.slice(6).trim()} (${address})`, feminine: true };
  return { text: `akt „${t}” (${address})`, feminine: false };
}

export type ArticleNoticeKind = 'pending' | 'in_force' | 'unknown';

export interface ArticleNotice {
  kind: ArticleNoticeKind;
  title: string;
  text: string;
}

/**
 * Tekst ramki nad artykułem objętym zmianą po tekście jednolitym.
 * pending – wejdzie w życie (albo wchodzi dziś); in_force – już obowiązuje, a tekst w aplikacji jej nie uwzględnia;
 * unknown – brak daty wejścia w życie. tjAddress – adres tekstu jednolitego („Dz.U. 2026 poz. 1245”).
 * Dodanie artykułu ('add'): w tekście jednolitym go nie ma (albo jest jako uchylony) – treść jest w akcie zmieniającym.
 */
export function articleAmendmentNotice(
  { amendment, op }: ArticleAmendment,
  today: IsoDate,
  tjAddress: string | null,
): ArticleNotice {
  const subj = actSubject(amendment.act_title, amendment.act_eli);
  const cd = entryCountdown(amendment.entry_into_force, today);
  const date = formatDatePl(amendment.entry_into_force);
  const tj = tjAddress ? ` (z tekstu jednolitego ${tjAddress})` : '';
  const tjName = tjAddress ? `Tekst jednolity ${tjAddress}` : 'Tekst jednolity';

  if (cd.state === 'future' || cd.state === 'today') {
    const when = cd.state === 'today' ? `Wchodzi w życie dziś (${date}).` : `Wchodzi w życie ${date} (${cd.label}).`;
    const what =
      op === 'repeal'
        ? `Ten artykuł uchyla ${subj.text}.`
        : op === 'add'
          ? `Artykuł o tym numerze dodaje ${subj.text}.`
          : `Ten artykuł zmienia ${subj.text}.`;
    const below =
      op === 'repeal'
        ? 'Do tego dnia obowiązuje tekst poniżej.'
        : op === 'add'
          ? 'Treść nowego artykułu jest w akcie zmieniającym.'
          : 'Tekst poniżej to brzmienie przed zmianą.';
    const noun = op === 'repeal' ? 'Uchylenie' : op === 'add' ? 'Nowy artykuł' : 'Zmiana';
    const title = cd.state === 'today' ? `${noun} od dziś` : `${noun} w drodze`;
    return { kind: 'pending', title, text: `${what} ${when} ${below}` };
  }

  if (cd.state === 'past') {
    const verb = op === 'repeal' ? 'uchylił' : op === 'add' ? 'dodał' : 'zmienił';
    const past = `${verb}${subj.feminine ? 'a' : ''}`;
    const inForce = subj.feminine ? 'obowiązująca' : 'obowiązujący';
    const what =
      op === 'add' ? `Artykuł o tym numerze ${past} ${subj.text}` : `Ten artykuł ${past} ${subj.text}`;
    if (op === 'add') {
      return {
        kind: 'in_force',
        title: 'Nowy artykuł już obowiązuje',
        text: `${what}, ${inForce} od ${date}. ${tjName} jeszcze go nie zawiera – treść artykułu jest w akcie zmieniającym.`,
      };
    }
    const change = op === 'repeal' ? 'uchylenia' : 'tej zmiany';
    return {
      kind: 'in_force',
      title: op === 'repeal' ? 'Uchylenie już obowiązuje' : 'Zmiana już obowiązuje',
      text: `${what}, ${inForce} od ${date}. Tekst poniżej${tj} nie uwzględnia jeszcze ${change} – sprawdź akt zmieniający.`,
    };
  }

  const what =
    op === 'repeal'
      ? `Ten artykuł uchyla ${subj.text}.`
      : op === 'add'
        ? `Artykuł o tym numerze dodaje ${subj.text}.`
        : `Ten artykuł zmienia ${subj.text}.`;
  return {
    kind: 'unknown',
    title: 'Zmiana po tekście jednolitym',
    text: `${what} Nie znamy daty wejścia w życie – sprawdź akt zmieniający. ${
      op === 'add' ? `${tjName} jeszcze go nie zawiera.` : 'Tekst poniżej nie uwzględnia tej zmiany.'
    }`,
  };
}

/** Zastrzeżenie pod ramką: data to wejście w życie aktu, a pojedyncze przepisy mogą wchodzić później. */
export const STAGED_ENTRY_NOTE =
  'Podana data to wejście w życie aktu zmieniającego – niektóre jego przepisy mogą wchodzić w życie w innym terminie.';
