export type ThemeMode = 'system' | 'light' | 'dark';

export interface NoteSettings {
  title?: string;
  fontSize?: number;
  lineHeight?: number;
  sourceLineHeight?: number;
  codeLineHeight?: number;
  codeBlockHeader?: boolean;
}

export interface GlobalSettings {
  title: string;
  fontSize: number;
  lineHeight: number;
  sourceLineHeight: number;
  codeLineHeight: number;
  pinnedNoteDragDelayMs: number;
  wysiwygPreview: boolean;
  preventExtraEmptyParagraphs: boolean;
  legacyLineBreakMode: boolean;
  autoLineBreak: boolean;
  showTildeReplacementButton: boolean;
  tildeReplacement: boolean;
  codeBlockHeader: boolean;
  preventUsedImageDeletion: boolean;
  mode: ThemeMode;
}

export interface NoteMetadata {
  createdAt: number;
  lastModified: number;
  deletedAt?: number;
}

export interface ListItemBase {
  parentId?: string | null;
  deletionGroup?: string;
  id: string;
  title: string;
  metadata: NoteMetadata;
  isPinned: boolean;
  pinnedAt?: number;
  pinOrder?: number;
}

export interface Note extends ListItemBase {
  content: string;
  settings: NoteSettings;
}

/** Lightweight list/recycle-bin record that intentionally excludes Markdown. */
export interface NoteSummary extends ListItemBase {
  imageIds?: string[];
}

/** A summary is hydrated to a full note only after its content is requested. */
export type NoteListEntry = NoteSummary | Note;

export interface StoredImage {
  id: string;
  blob: Blob;
  deletedAt: number | null;
}

export interface NavigationHistoryState {
  view: string;
  params?: {
    noteId?: string | null;
    folderId?: string | null;
    inEditMode?: boolean;
    isGlobal?: boolean;
  };
}

/** Folder timestamps distinguish direct edits from derived subtree activity. */
export interface Folder extends ListItemBase {
  kind: 'folder';
  parentId: string | null;
  ownModifiedAt: number;
}

export type ListItem = NoteListEntry | Folder;
export interface TreeSnapshot {
  notes: NoteSummary[];
  folders: Folder[];
}
