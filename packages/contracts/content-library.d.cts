import type { PhotoCrop } from "./resume-content-schema.cjs";
import type { z } from "zod";
import type {
  RichText,
  Skill,
  WorkProject,
  AwardEntry,
  CertificationEntry,
  ContactInformation,
  EducationEntry,
  ProjectEntry,
  PublicationEntry,
  SkillCategory,
  VolunteerEntry,
  WorkEntry,
} from "./resume-content";

export type LibraryKind =
  | "personal"
  | "experience"
  | "education"
  | "projects"
  | "skills"
  | "certifications"
  | "languages"
  | "links"
  | "summary"
  | "awards"
  | "volunteering"
  | "publications";

export interface LibraryBullet {
  id: string;
  text: string;
}

export interface LibraryEntryContent {
  kind: LibraryKind;
  fields: Record<string, string>;
  details?: string;
  summary?: string;
  description?: RichText;
  photo?: string;
  photoCrop?: PhotoCrop;
  logo?: string;
  projects?: WorkProject[];
  skills?: Skill[];
  current?: boolean;
  bullets?: LibraryBullet[];
}

export interface LibraryEntry {
  id: string;
  revision: number;
  archived: boolean;
  archiveToken?: string | null;
  updatedAt: string;
  content: LibraryEntryContent;
}

interface EntryChange {
  expectedRevision: number;
  content: LibraryEntryContent;
}

export const singletonLibraryKinds: readonly LibraryKind[];
export const librarySections: Record<
  LibraryKind,
  { label: string; fields: Readonly<Record<string, string>> }
>;
export const libraryEntrySchema: z.ZodType<LibraryEntry>;
export const libraryEntryContentSchema: z.ZodType<LibraryEntryContent>;
export const libraryListSchema: z.ZodType<LibraryEntry[]>;
export const createLibraryEntrySchema: z.ZodType<{
  id: string;
  content: LibraryEntryContent;
}>;
export const updateLibraryEntrySchema: z.ZodType<EntryChange>;
export const archiveLibraryEntrySchema: z.ZodType<{
  expectedRevision: number;
  expectedArchiveToken: string | null;
  archived: boolean;
}>;
export const libraryStatusSchema: z.ZodType<{ hasEntries: boolean }>;

export const deleteLibraryEntrySchema: z.ZodType<{
  expectedRevision: number;
  expectedArchiveToken: string;
}>;

export type LinkFields = Pick<
  ContactInformation,
  "linkedin" | "github" | "website"
>;
export type PersonalFields = Omit<ContactInformation, keyof LinkFields> & {
  targetTitle: string;
  photo?: string;
  photoCrop?: PhotoCrop;
};

export type LibraryValue =
  | { kind: "personal"; value: PersonalFields }
  | {
      kind: "links";
      value: LinkFields;
      originalFields?: Record<string, string>;
      legacyUrlField?: "linkedin" | "github" | "website";
    }
  | { kind: "summary"; value: { summary: string } }
  | { kind: "experience"; value: WorkEntry }
  | { kind: "education"; value: EducationEntry }
  | { kind: "projects"; value: ProjectEntry }
  | { kind: "skills"; value: SkillCategory; legacySingle?: boolean }
  | { kind: "languages"; value: Skill }
  | { kind: "certifications"; value: CertificationEntry }
  | { kind: "awards"; value: AwardEntry }
  | { kind: "volunteering"; value: VolunteerEntry }
  | { kind: "publications"; value: PublicationEntry };

export function libraryValue(
  id: string,
  content: LibraryEntryContent,
): LibraryValue;
