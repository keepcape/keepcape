import { getRandomId } from "@foxycape/core/kernal/common/uuid";
import type {
    ContentRange,
    FixedContentRange,
    ReflowableContentRange,
} from "@foxycape/core/kernal/ContentRange";
import type { Mark, MarkStyleName, MarkType, Note } from "@/storage/models/mark";
import { getNotes } from "@/storage/models/mark";

export type { Mark, Note };
export { getNotes, markMatchesKeyword } from "@/storage/models/mark";

export type UpsertNoteInput = {
    id?: string;
    content: string;
};

export const NOTE_MAX_LENGTH = 2000;

export const getLatestNote = (mark: Pick<Mark, "notes">): Note | undefined => {
    const notes = getNotes(mark);
    if (notes.length === 0) {
        return undefined;
    }
    return notes.reduce((latest, note) =>
        note.updatedAt > latest.updatedAt ? note : latest,
    );
};

export const upsertNote = (mark: Mark, input: UpsertNoteInput): Note => {
    if (input.content.length > NOTE_MAX_LENGTH) {
        throw new Error(`Note content exceeds ${NOTE_MAX_LENGTH} characters`);
    }
    const now = Date.now();
    if (input.id) {
        const existing = mark.notes?.find((note) => note.id === input.id);
        if (existing) {
            existing.content = input.content;
            existing.updatedAt = now;
            return existing;
        }
    }
    const note: Note = {
        id: input.id || getRandomId(),
        content: input.content,
        createdAt: now,
        updatedAt: now,
    };
    if (!mark.notes) {
        mark.notes = [];
    }
    mark.notes.push(note);
    return note;
};

export const removeNote = (mark: Mark, noteId: string): void => {
    if (!mark.notes) {
        return;
    }
    mark.notes = mark.notes.filter((note) => note.id !== noteId);
    if (mark.notes.length === 0) {
        delete mark.notes;
    }
};

export const buildMark = (
    simpleId: string,
    type: MarkType,
    text: string,
    styleName: MarkStyleName,
    contentRange: ContentRange,
    markId: string,
    customColor?: string,
    url?: string,
): Mark => {
    const now = Date.now();
    const pageNumber =
        contentRange.kind === "fixed"
            ? contentRange.geometries[0]?.pageNumber
            : undefined;
    return {
        markId,
        simpleId,
        type,
        text,
        styleName,
        customColor,
        contentRange,
        pageNumber,
        url,
        createdAt: now,
        updatedAt: now,
    };
};

export const getFixedContentRange = (mark: Mark): FixedContentRange | undefined => {
    const range = mark.contentRange as ContentRange | undefined;
    if (!range) {
        return undefined;
    }
    if (range.kind === "fixed") {
        return range;
    }
    const geometries = (range as { geometries?: FixedContentRange["geometries"] }).geometries;
    if (Array.isArray(geometries) && geometries.length > 0) {
        return { kind: "fixed", geometries };
    }
    return undefined;
};

/**
 * Resolve a mark-query url to a page number.
 * Pure digits ("3") and PDF spine urls ("3.pdf") map to pageNumber for old Dexie rows.
 */
export const parseMarkQueryPageNumber = (url: string): number | undefined => {
    const trimmed = url.trim();
    if (/^\d+$/.test(trimmed)) {
        return Number.parseInt(trimmed, 10);
    }
    const spine = /^(\d+)\.pdf$/i.exec(trimmed);
    if (spine) {
        return Number.parseInt(spine[1], 10);
    }
    return undefined;
};

export const markMatchesPageNumber = (mark: Mark, pageNumber: number): boolean =>
    mark.pageNumber === pageNumber ||
    (getFixedContentRange(mark)?.geometries.some((g) => g.pageNumber === pageNumber) ?? false);

export const getReflowableContentRange = (
    mark: Pick<Mark, "contentRange">,
): ReflowableContentRange | undefined =>
    mark.contentRange.kind === "reflowable" ? mark.contentRange : undefined;

export const getReflowableFallbackContentRange = (
    mark: Pick<Mark, "fallbackContentRange">,
): ReflowableContentRange | undefined =>
    mark.fallbackContentRange?.kind === "reflowable" ? mark.fallbackContentRange : undefined;
