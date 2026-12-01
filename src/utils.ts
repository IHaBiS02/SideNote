// === Blob URL 추적 ===

export interface BlobUrlTracker {
  create(blob: Blob): string;
  revokeAll(): void;
  revoke(url: string): void;
  getCount(): number;
}

function createBlobUrlTracker(): BlobUrlTracker {
  const trackedBlobUrls = new Set<string>();

  return {
    create(blob) {
      const url = URL.createObjectURL(blob);
      trackedBlobUrls.add(url);
      return url;
    },

    revokeAll() {
      for (const url of trackedBlobUrls) {
        URL.revokeObjectURL(url);
      }
      trackedBlobUrls.clear();
    },

    revoke(url) {
      if (trackedBlobUrls.has(url)) {
        URL.revokeObjectURL(url);
        trackedBlobUrls.delete(url);
      }
    },

    getCount() {
      return trackedBlobUrls.size;
    }
  };
}

const defaultBlobUrlTracker = createBlobUrlTracker();

/**
 * Creates a blob URL and tracks it for later cleanup.
 * @param {Blob} blob The blob to create a URL for.
 * @returns {string} The created blob URL.
 */
function createTrackedBlobUrl(blob: Blob): string {
  return defaultBlobUrlTracker.create(blob);
}

/**
 * Revokes all tracked blob URLs and clears the tracking set.
 */
function revokeAllBlobUrls(): void {
  defaultBlobUrlTracker.revokeAll();
}

/**
 * Revokes a single tracked blob URL.
 * @param {string} url The blob URL to revoke.
 */
function revokeTrackedBlobUrl(url: string): void {
  defaultBlobUrlTracker.revoke(url);
}

/**
 * Returns the current count of tracked blob URLs (for testing).
 * @returns {number}
 */
function getTrackedBlobUrlCount(): number {
  return defaultBlobUrlTracker.getCount();
}

// === 유틸리티 함수들 ===

/**
 * Gets a timestamp string.
 * @returns {string} The timestamp string.
 */
function getTimestamp(): string {
  // 날짜/시간을 YYYY_MM_DD_HH_MM_SS 형식으로 변환
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const seconds = String(now.getSeconds()).padStart(2, '0');
  return `${year}_${month}_${day}_${hours}_${minutes}_${seconds}`;
}

/**
 * Sanitizes a filename.
 * @param {string} filename The filename to sanitize.
 * @returns {string} The sanitized filename.
 */
function sanitizeFilename(filename: string): string {
  // 파일명에 사용할 수 없는 문자를 언더스코어(_)로 대체
  return filename.replace(/[/\\?%*:|"<>]/g, '_');
}

/**
 * Downloads a file.
 * @param {Blob} blob The blob to download.
 * @param {string} fileName The name of the file.
 */
function downloadFile(blob: Blob, fileName: string): void {
  // 임시 <a> 태그를 생성하여 파일 다운로드
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);  // Blob을 URL로 변환
  a.download = fileName;
  a.click();  // 자동 클릭으로 다운로드 수행
  URL.revokeObjectURL(a.href);  // 메모리 정리를 위해 URL 제거
}

/**
 * Extracts image IDs from a string of content.
 * @param {string} content The content to extract image IDs from.
 * @returns {Array<string>} An array of image IDs.
 */
function extractImageIds(content: string): string[] {
  // 마크다운 이미지 문법에서 이미지 ID 추출
  const imageRegex = /!\[.*?\]\(images\/(.*?)\.png\)/g;
  const ids = new Set<string>();  // 중복 제거를 위해 Set 사용
  let match: RegExpExecArray | null;
  while ((match = imageRegex.exec(content)) !== null) {
    ids.add(match[1]);  // 캡쳐그룹에서 이미지 ID 추출
  }
  return Array.from(ids);  // Set을 배열로 변환하여 반환
}

/**
 * Derives the default note title from the first line of Markdown content.
 */
function deriveDefaultNoteTitle(content: string): string {
  const firstLine = content.trim().split('\n')[0];
  return firstLine.substring(0, 30) || 'New Note';
}

/**
 * Highlights source code to hljs HTML spans, returning null when highlighting
 * is unavailable or the requested language is unrecognized.
 */
function highlightCodeToHtml(code: string, requestedLanguage: string): string | null {
  if (
    !globalThis.hljs?.highlight
    || !globalThis.hljs?.highlightAuto
    || !globalThis.hljs?.getLanguage
  ) {
    return null;
  }

  if (!requestedLanguage) {
    return globalThis.hljs.highlightAuto(code).value;
  }
  if (globalThis.hljs.getLanguage(requestedLanguage)) {
    return globalThis.hljs.highlight(code, {
      language: requestedLanguage,
      ignoreIllegals: true,
    }).value;
  }
  return null;
}

// Export all functions
export {
  createBlobUrlTracker,
  createTrackedBlobUrl,
  revokeAllBlobUrls,
  revokeTrackedBlobUrl,
  getTrackedBlobUrlCount,
  getTimestamp,
  sanitizeFilename,
  downloadFile,
  extractImageIds,
  deriveDefaultNoteTitle,
  highlightCodeToHtml
};
