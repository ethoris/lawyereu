// Typy odpowiedzi API Sejmu (https://api.sejm.gov.pl/sejm) – procesy legislacyjne i kadencje.
//
// Wyprowadzone z prawdziwych odpowiedzi w data/samples/sejm/ (processes_modified.json, process_*.json,
// terms.json) i z openapi.json (schematy ProcessHeader, ProcessDetails, ProcessStage*, Term).
//
// Ustalenia z próbek, które NIE wynikają z openapi.json:
// - Pole ELI na liście i w szczegółach ma klucz `ELI` (openapi mówi też o `eLI` – w praktyce nie występuje),
//   tak samo `UE` (nie `uE`/`ue`).
// - `stageType` bywa NIEOBECNE (np. etap „Rozpatrywanie na forum Sejmu” w procesach typu „wniosek”,
//   „lista kandydatów”, „informacja rządowa” – zob. proces 105 w kadencji 10). `date` też bywa nieobecne
//   (zawsze dla `End` z „Uchwalono”/„Odrzucono”, ale `End` „Wycofano” ma datę – process_1041.json).
// - `documentTypeEnum` bywa nieobecne (np. „informacja rządowa”, process_2557.json).
// - Daty-czasy (`changeDate`, `webGeneratedDate`, `voting.date`, `prints.lastChanged`) są w czasie lokalnym
//   Europe/Warsaw, bez strefy (zob. time.ts).

/** 'yyyy-MM-dd' */
export type SejmDate = string;
/** 'yyyy-MM-ddTHH:mm:ss' – czas lokalny Europe/Warsaw, bez strefy. */
export type SejmLocalDateTime = string;

export type ProcessType = 'DRAFT_RESOLUTION' | 'BILL' | 'OTHER' | 'CONSTITUTIONAL_TRIBUNAL_RULING';
export type UeStatus = 'NO' | 'ADAPTATION' | 'ENFORCEMENT';
export type UrgencyStatus = 'NORMAL' | 'URGENT' | 'URGENT_WITHDRAWN';
export type ReferralType = 'NORMAL' | 'ADDITIONAL' | 'OPINION' | 'ADDITIONAL_OPINION' | 'WITHDRAWAL';

export interface SejmLink {
  href: string;
  /** W próbkach: 'isap', 'eli', 'eli-api', 'pdf'. */
  rel: string;
}

export interface PrintInfo {
  count: number;
  lastChanged?: SejmLocalDateTime;
  link: string;
}

/** GET /sejm/term → Term[]; GET /sejm/term{n} → Term. */
export interface Term {
  num: number;
  from: SejmDate;
  /** Brak dla bieżącej kadencji. */
  to?: SejmDate;
  current: boolean;
  prints?: PrintInfo;
}

export interface ProcessDocument {
  number?: string;
  registeredDate?: SejmDate;
  documentDate?: SejmDate;
  title?: string;
}

/** Element listy GET /sejm/term{n}/processes. */
export interface ProcessHeader {
  term: number;
  /** Numer druku, np. '2557'. */
  number: string;
  title: string;
  titleFinal?: string;
  description?: string;
  comments?: string;
  documentDate?: SejmDate;
  documentType: string;
  documentTypeEnum?: ProcessType;
  processStartDate?: SejmDate;
  closureDate?: SejmDate;
  changeDate: SejmLocalDateTime;
  webGeneratedDate?: SejmLocalDateTime;
  passed: boolean;
  /** Np. 'DU/2026/1686' albo 'MP/2023/1261'. Tylko po publikacji. */
  ELI?: string;
  /** Np. 'WDU20260001686'. */
  address?: string;
  /** Np. 'Dz.U. 2026 poz. 1686'. */
  displayAddress?: string;
  UE?: UeStatus;
  urgencyStatus?: UrgencyStatus;
  urgencyWithdrawDate?: SejmDate;
  shortenProcedure?: boolean;
  printsConsideredJointly?: string[];
  links: SejmLink[];
}

// ---------------------------------------------------------------------------
// Etapy (drzewo z `children`)
// ---------------------------------------------------------------------------

/** stageType spotykane w próbkach i w openapi.json (lista otwarta – API może dodać nowe). */
export type KnownStageType =
  | 'Start'
  | 'Opinion'
  | 'GovermentPosition'
  | 'ReadingReferral'
  | 'Referral'
  | 'Reading'
  | 'PublicHearing'
  | 'CommitteeWork'
  | 'CommitteeReport'
  | 'SejmReading'
  | 'Voting'
  | 'SenatePosition'
  | 'SenatePositionConsideration'
  | 'ToPresident'
  | 'PresidentSignature'
  | 'Veto'
  | 'PresidentToTribunal'
  | 'PresidentMotionConsideration'
  | 'ConstitutionalTribunalRuling'
  | 'ConstitutionInconsistencyRemovalConsideration'
  | 'End';

export interface Voting {
  yes?: number;
  no?: number;
  abstain?: number;
  present?: number;
  notParticipating?: number;
  totalVoted?: number;
  term?: number;
  sitting?: number;
  sittingDay?: number;
  votingNumber?: number;
  date?: SejmLocalDateTime;
  title?: string;
  description?: string;
  topic?: string;
  kind?: 'ELECTRONIC' | 'TRADITIONAL' | 'ON_LIST';
  majorityType?: string;
  majorityVotes?: number;
  links?: SejmLink[];
}

/**
 * Etap procesu. Jeden płaski interfejs z polami opcjonalnymi zamiast unii po `stageType`,
 * bo `stageType` bywa nieobecne, a lista typów jest otwarta.
 */
export interface ProcessStage {
  stageName: string;
  /** Brak w części etapów (np. „Rozpatrywanie na forum Sejmu” w procesach niebędących ustawami). */
  stageType?: KnownStageType | (string & {});
  date?: SejmDate;
  children?: ProcessStage[];

  // SejmReading, SenatePositionConsideration, PresidentMotionConsideration, …
  sittingNum?: number;
  decision?: string;
  comment?: string;
  /** SejmReading (III czytanie): PDF tekstu ustawy po III czytaniu. */
  textAfter3?: string;

  // Start, CommitteeReport, SenatePosition, Veto
  printNumber?: string;
  otherDocuments?: ProcessDocument[];

  // Referral
  committeeCode?: string;
  type?: ReferralType | (string & {});
  reportDate?: SejmDate;
  remarks?: string;

  // Reading
  continuedOn?: SejmDate[];

  // CommitteeReport
  subCommittee?: boolean;
  reportFile?: string;
  rapporteurName?: string;
  rapporteurID?: string;
  minorityMotions?: number;
  proposal?: string;

  // SenatePosition
  position?: string;

  // Voting
  voting?: Voting;

  // PresidentSignature
  omittedInconsistent?: boolean;

  // Veto
  govermentPositionDate?: SejmDate;

  // Opinion
  organ?: string;
  opinionReceived?: SejmDate;
  toCommission?: string;

  // GovermentPosition
  title?: string;

  // ConstitutionalTribunalRuling
  verdict?: string;
  publisher?: string;
  publicationYear?: string;
  publicationNumber?: string;
  publicationPosition?: string;
  links?: SejmLink[];
}

/** GET /sejm/term{n}/processes/{num}. */
export interface ProcessDetails extends ProcessHeader {
  stages: ProcessStage[];
  legislativeCommittee?: boolean;
  principleOfSubsidiarity?: boolean;
  rclNum?: string;
  rclLink?: string;
  otherDocuments?: ProcessDocument[];
}

/** Rozpoznaje szczegóły procesu (z `stages`) wśród elementów listy/szczegółów. */
export function isProcessDetails(p: ProcessHeader | ProcessDetails): p is ProcessDetails {
  return Array.isArray((p as Partial<ProcessDetails>).stages);
}
