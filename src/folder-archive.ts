import type JSZipType from 'jszip';
import { addNoteToZip, createNoteFolderName, parseSnote, createNoteFromParsedSnote } from './import_export.js';
import { mutateTree } from './database/tree.js';
import { updateFolderDates } from './folder-model.js';
import { compareItems, nextPinOrder, parentOf } from './list-order.js';
import type { Folder, Note, StoredImage } from './types.js';

interface ArchiveNote {
  id: string;
  folder: string;
  parentId: string | null;
  isPinned: boolean;
  pinOrder?: number;
  pinnedAt?: number;
}

interface TreeManifest {
  formatVersion: 2;
  folders: Folder[];
  notes: ArchiveNote[];
}

function optionalPinFields(item: { pinOrder?: number; pinnedAt?: number }): {
  pinOrder?: number;
  pinnedAt?: number;
} {
  return {
    ...(item.pinOrder === undefined ? {} : { pinOrder: item.pinOrder }),
    ...(item.pinnedAt === undefined ? {} : { pinnedAt: item.pinnedAt }),
  };
}

export async function createTreeArchive(
  notes: Note[],
  folders: Folder[],
  options: { addTwoSpaceLineBreaks?: boolean; useTitleFolderNames?: boolean } = {},
): Promise<JSZipType> {
  const zip = new JSZip();
  const manifest: TreeManifest = {
    formatVersion: 2,
    folders: structuredClone(folders.filter(f => !f.metadata.deletedAt)),
    notes: [],
  };
  const used = new Set<string>();
  for (const note of notes) {
    const path = createNoteFolderName(note, used, options);
    const target = zip.folder(path);
    if (!target) throw new Error('Could not create archive folder');
    await addNoteToZip(target, note, options);
    manifest.notes.push({
      id: note.id,
      folder: path,
      parentId: parentOf(note),
      isPinned: note.isPinned,
      ...optionalPinFields(note),
    });
  }
  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  return zip;
}

export async function isTreeArchive(zip: JSZipType): Promise<boolean> {
  const manifest = zip.file('manifest.json');
  if (!manifest) return false;
  try {
    const parsed: unknown = JSON.parse(await manifest.async('string'));
    return Boolean(
      parsed
      && typeof parsed === 'object'
      && (parsed as Partial<TreeManifest>).formatVersion === 2,
    );
  } catch {
    return false;
  }
}

async function parseAndValidateManifest(zip: JSZipType): Promise<{
  manifest: TreeManifest;
  idMap: Map<string, string>;
}> {
  const manifestFile = zip.file('manifest.json');
  if (!manifestFile) throw new Error('Missing manifest');

  let parsed: unknown;
  try {
    parsed = JSON.parse(await manifestFile.async('string'));
  } catch {
    throw new Error('Invalid tree manifest');
  }

  const data = parsed as Partial<TreeManifest> | null;
  if (!data || typeof data !== 'object' || data.formatVersion !== 2 || !Array.isArray(data.notes) || !Array.isArray(data.folders)) {
    throw new Error('Invalid tree manifest');
  }

  const idMap = new Map<string, string>();
  const folderIds = new Set(data.folders.map(f => f?.id));
  for (const entry of [...data.folders, ...data.notes]) {
    if (
      !entry
      || typeof entry.id !== 'string'
      || !entry.id
      || idMap.has(entry.id)
      || (entry.parentId !== null && (typeof entry.parentId !== 'string' || !folderIds.has(entry.parentId)))
      || typeof entry.isPinned !== 'boolean'
      || (entry.pinOrder !== undefined && !Number.isFinite(entry.pinOrder))
      || (entry.pinnedAt !== undefined && !Number.isFinite(entry.pinnedAt))
    ) {
      throw new Error('Invalid item or parent');
    }
    idMap.set(entry.id, crypto.randomUUID());
  }

  return { manifest: data as TreeManifest, idMap };
}

function remapArchiveFolders(rawFolders: readonly Folder[], idMap: ReadonlyMap<string, string>): Folder[] {
  const folders: Folder[] = rawFolders.map(folder => {
    if (
      folder.kind !== 'folder'
      || typeof folder.title !== 'string'
      || !folder.title.trim()
      || !Number.isFinite(folder.ownModifiedAt)
      || !Number.isFinite(folder.metadata?.createdAt)
      || !Number.isFinite(folder.metadata?.lastModified)
      || folder.metadata.deletedAt
    ) {
      throw new Error('Invalid folder');
    }

    const mappedId = idMap.get(folder.id);
    const mappedParentId = folder.parentId === null ? null : idMap.get(folder.parentId);
    if (!mappedId || (folder.parentId !== null && !mappedParentId)) {
      throw new Error('Invalid item or parent');
    }

    return {
      kind: 'folder',
      id: mappedId,
      title: folder.title,
      parentId: mappedParentId ?? null,
      ownModifiedAt: folder.ownModifiedAt,
      metadata: {
        createdAt: folder.metadata.createdAt,
        lastModified: folder.metadata.lastModified,
      },
      isPinned: folder.isPinned,
      ...optionalPinFields(folder),
    };
  });

  // Reject cycles before decompressing bodies/images.
  updateFolderDates({ notes: [], folders });
  return folders;
}

async function parseArchiveNotes(
  zip: JSZipType,
  rawNotes: readonly ArchiveNote[],
  idMap: ReadonlyMap<string, string>,
): Promise<{ notes: Note[]; images: StoredImage[] }> {
  const paths = new Set<string>();
  const notes: Note[] = [];
  const images = new Map<string, StoredImage>();
  const imageIds = new Map<string, string>();

  for (const entry of rawNotes) {
    if (
      typeof entry.folder !== 'string'
      || !entry.folder
      || /[\\/]/.test(entry.folder)
      || entry.folder === '.'
      || entry.folder === '..'
      || paths.has(entry.folder)
    ) {
      throw new Error('Invalid note archive path');
    }
    paths.add(entry.folder);

    const noteFolder = zip.folder(entry.folder);
    if (!noteFolder || !zip.file(`${entry.folder}/metadata.json`) || !zip.file(`${entry.folder}/note.md`)) {
      throw new Error('Missing note files');
    }

    const parsed = await parseSnote(noteFolder);
    if (typeof parsed.title !== 'string') throw new Error('Invalid note title');

    for (const image of parsed.images) {
      let newId = imageIds.get(image.id);
      if (!newId) {
        newId = crypto.randomUUID();
        imageIds.set(image.id, newId);
      }
      parsed.content = parsed.content.split(`images/${image.id}.png`).join(`images/${newId}.png`);
      images.set(newId, { id: newId, blob: image.blob, deletedAt: null });
    }

    const mappedParentId = entry.parentId === null ? null : idMap.get(entry.parentId) ?? null;
    const note = createNoteFromParsedSnote(parsed, {
      id: idMap.get(entry.id),
      isPinned: entry.isPinned,
      pinOrder: entry.pinOrder,
      pinnedAt: entry.pinnedAt,
    });
    note.parentId = mappedParentId;
    notes.push(note);
  }

  return { notes, images: [...images.values()] };
}

/** Validate everything before writing. Remap item and image IDs for lossless merging. */
export async function importTreeArchive(zip: JSZipType): Promise<void> {
  const { manifest, idMap } = await parseAndValidateManifest(zip);
  const folders = remapArchiveFolders(manifest.folders, idMap);
  const { notes, images } = await parseArchiveNotes(zip, manifest.notes, idMap);

  await mutateTree(tree => {
    const imported = [...notes, ...folders]
      .filter(i => parentOf(i) === null && i.isPinned)
      .sort(compareItems);
    const importedNoteIds = new Set(notes.map(n => n.id));
    const existingRootItems = [
      ...tree.notes.filter(n => !importedNoteIds.has(n.id)),
      ...tree.folders,
    ].filter(i => !i.metadata.deletedAt && parentOf(i) === null);
    let nextPin = nextPinOrder(existingRootItems);

    const summaryById = new Map(tree.notes.map(n => [n.id, n]));
    for (const item of imported) {
      item.pinOrder = nextPin++;
      const summary = summaryById.get(item.id);
      if (summary) summary.pinOrder = item.pinOrder;
    }
    tree.folders.push(...folders);
  }, { notes, images });
}
