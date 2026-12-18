import type { BrandLogoWrite, StoredBrand, StoredBrandLogo } from "@/features/workspace-brand/workspace-brand.repo";
import type {
  BookingAssignmentKind,
  BookingImageShownKind,
  BookingLinkRow,
  BookingNameShownKind,
  WorkspaceBookingLinkRow,
} from "./booking.schema";

export type BookingHostWrite = { userId: string; calendarId: string };

export type BookingLinkWrite = {
  calendarId: string | null;
  title: string;
  description: string | null;
  durationMinutes: number;
  bufferMinutes: number;
  minNoticeMinutes: number;
  horizonDays: number;
  timeZone: string;
  workingHours: unknown;
  withVideo: boolean;
  personTypeId: string | null;
  personRelationshipId: string | null;
  recordTypeId: string | null;
  startFieldId: string | null;
  questions: unknown;
  successMessage: string | null;
  enabled: boolean;
  assignment: BookingAssignmentKind;
  inviteeChanges: boolean;
  nameShown: BookingNameShownKind;
  customName: string | null;
  imageShown: BookingImageShownKind;
  showDuration: boolean;
  showVideo: boolean;
  accentColor: string | null;
  bookableFrom: string | null;
  bookableUntil: string | null;
  blockedDates: string[];
  excludedCalendarIds: string[];
  image?: BrandLogoWrite | null;
};

export type BookingHostCandidate = { userId: string; name: string; calendarId: string; avatarUrl: string | null };

export type BookingLinkLookup = BookingLinkRow & {
  hostName: string;
  hostAvatarUrl: string | null;
  workspaceName: string | null;
  brand: StoredBrand | null;
  companyDeleting: boolean;
  hostCandidates: BookingHostCandidate[];
};

export abstract class BookingLinkRepo {
  abstract list(): Promise<BookingLinkRow[]>;
  abstract listWorkspace(): Promise<WorkspaceBookingLinkRow[]>;
  abstract find(id: string): Promise<BookingLinkRow | null>;
  abstract countOwn(): Promise<number>;
  abstract create(token: string, data: BookingLinkWrite, hosts: BookingHostWrite[]): Promise<BookingLinkRow>;
  abstract update(
    id: string,
    data: Partial<BookingLinkWrite>,
    hosts?: BookingHostWrite[],
  ): Promise<BookingLinkRow | null>;
  abstract delete(id: string, now: Date): Promise<boolean>;
  abstract countUpcomingConfirmed(id: string, now: Date): Promise<number>;
  abstract findByTokenUnscoped(token: string): Promise<BookingLinkLookup | null>;
  abstract findImageByKeyUnscoped(imageKey: string): Promise<StoredBrandLogo | null>;
}
