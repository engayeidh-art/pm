/**
 * Direct Excel File Sync Engine using the File System Access API (Chrome / Edge)
 * with graceful Export/Download fallback for Safari / iOS.
 */

export interface PickedExcelFile {
  handle: FileSystemFileHandle;
  file: File;
  buffer: ArrayBuffer;
}

export interface WriteResult {
  ok: boolean;
  locked?: boolean;
  permissionDenied?: boolean;
  lastModified?: number;
  errorMessage?: string;
}

declare global {
  interface Window {
    showOpenFilePicker?: (options?: {
      multiple?: boolean;
      types?: Array<{
        description?: string;
        accept: Record<string, string[]>;
      }>;
    }) => Promise<FileSystemFileHandle[]>;
    showSaveFilePicker?: (options?: {
      suggestedName?: string;
      types?: Array<{
        description?: string;
        accept: Record<string, string[]>;
      }>;
    }) => Promise<FileSystemFileHandle>;
    showDirectoryPicker?: (options?: {
      mode?: 'read' | 'readwrite';
    }) => Promise<FileSystemDirectoryHandle>;
  }

  interface FileSystemHandle {
    queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
    requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  }
}

export function isFileSystemAccessSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.showOpenFilePicker === 'function';
}

export function buildBackupFileName(originalFileName: string): string {
  const dateStamp = new Date().toISOString().slice(0, 10);
  const dotIdx = originalFileName.lastIndexOf('.');
  if (dotIdx > 0) {
    const base = originalFileName.slice(0, dotIdx);
    const ext = originalFileName.slice(dotIdx);
    return `${base}_backup_${dateStamp}${ext}`;
  }
  return `${originalFileName}_backup_${dateStamp}.xlsx`;
}

export async function pickLocalExcelFile(): Promise<PickedExcelFile> {
  if (!window.showOpenFilePicker) {
    throw new Error('المتصفح لا يدعم الربط المباشر بالملفات. استخدم زر الرفع والتصدير اليدوي.');
  }

  const [handle] = await window.showOpenFilePicker({
    multiple: false,
    types: [
      {
        description: 'ملفات إكسل (Excel Workbook)',
        accept: {
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
          'application/vnd.ms-excel': ['.xls'],
        },
      },
    ],
  });

  const file = await handle.getFile();
  const buffer = await file.arrayBuffer();
  return { handle, file, buffer };
}

export async function ensureHandlePermission(
  handle: FileSystemHandle,
  mode: 'read' | 'readwrite' = 'readwrite',
  requestIfPrompt = true
): Promise<boolean> {
  try {
    if (typeof handle.queryPermission === 'function') {
      const current = await handle.queryPermission({ mode });
      if (current === 'granted') return true;
      if (!requestIfPrompt) return false;
    }
    if (typeof handle.requestPermission === 'function') {
      const requested = await handle.requestPermission({ mode });
      return requested === 'granted';
    }
    return true;
  } catch {
    return false;
  }
}

export async function readFileFromHandle(
  handle: FileSystemFileHandle
): Promise<{ file: File; buffer: ArrayBuffer }> {
  const file = await handle.getFile();
  const buffer = await file.arrayBuffer();
  return { file, buffer };
}

/**
 * Attempts to save a timestamped backup copy in the same directory (if directoryHandle granted)
 * or via File System Save Picker / browser download fallback.
 */
export async function createBackupCopy(
  originalBuffer: ArrayBuffer,
  originalFileName: string,
  directoryHandle?: FileSystemDirectoryHandle
): Promise<{ ok: boolean; backupFileName: string; method: 'same_folder' | 'download' }> {
  const backupFileName = buildBackupFileName(originalFileName);

  if (directoryHandle) {
    try {
      const granted = await ensureHandlePermission(directoryHandle, 'readwrite', false);
      if (granted) {
        const backupHandle = await directoryHandle.getFileHandle(backupFileName, { create: true });
        const writable = await backupHandle.createWritable();
        await writable.write(new Uint8Array(originalBuffer));
        await writable.close();
        return { ok: true, backupFileName, method: 'same_folder' };
      }
    } catch {
      // Fallback to browser download below
    }
  }

  downloadWorkbookBuffer(originalBuffer, backupFileName);
  return { ok: true, backupFileName, method: 'download' };
}

export async function pickBackupDirectory(): Promise<FileSystemDirectoryHandle | null> {
  if (!window.showDirectoryPicker) return null;
  try {
    return await window.showDirectoryPicker({ mode: 'readwrite' });
  } catch {
    return null;
  }
}

/**
 * Writes updated Excel workbook bytes directly back to the linked FileSystemFileHandle.
 * Detects Excel file lock errors and returns a clean `locked: true` flag.
 */
export async function writeBufferToHandle(
  handle: FileSystemFileHandle,
  buffer: ArrayBuffer
): Promise<WriteResult> {
  try {
    const hasPermission = await ensureHandlePermission(handle, 'readwrite', false);
    if (!hasPermission) {
      return {
        ok: false,
        permissionDenied: true,
        errorMessage: 'يلزم منح إذن الكتابة للملف لإتمام الحفظ التلقائي.',
      };
    }

    const writable = await handle.createWritable();
    await writable.write(new Uint8Array(buffer));
    await writable.close();

    const updatedFile = await handle.getFile();
    return {
      ok: true,
      lastModified: updatedFile.lastModified,
    };
  } catch (err: unknown) {
    const error = err as { name?: string; message?: string };
    const name = error?.name ?? '';
    const msg = (error?.message ?? '').toLowerCase();

    const isLocked =
      name === 'NoModificationAllowedError' ||
      name === 'InvalidStateError' ||
      name === 'AbortError' ||
      msg.includes('locked') ||
      msg.includes('busy') ||
      msg.includes('in use') ||
      msg.includes('unable to write');

    if (isLocked) {
      return {
        ok: false,
        locked: true,
        errorMessage: 'الملف مفتوح حالياً في Excel ومقفول — سكّر الملف في Excel ثم اضغط إعادة المحاولة.',
      };
    }

    if (name === 'NotAllowedError') {
      return {
        ok: false,
        permissionDenied: true,
        errorMessage: 'تم رفض إذن التعديل على الملف — أعد منح الصلاحية أو سكّر الملف في Excel.',
      };
    }

    return {
      ok: false,
      locked: true,
      errorMessage: 'تعذّر الحفظ في الملف مباشرة — تأكد أن الملف مغلق في Excel ثم أعد المحاولة.',
    };
  }
}

export function downloadWorkbookBuffer(buffer: ArrayBuffer, fileName: string): void {
  const safeName = fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * On iPhone / Safari mobile, offers native iOS Share Sheet (Save to Files / WhatsApp / Mail)
 * when available, and gracefully falls back to standard file download everywhere else.
 */
export async function shareOrDownloadWorkbook(
  buffer: ArrayBuffer,
  fileName: string
): Promise<'shared' | 'downloaded'> {
  const safeName = fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;
  try {
    const file = new File([buffer], safeName, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const nav = navigator as Navigator & {
      canShare?: (data: { files?: File[] }) => boolean;
      share?: (data: { files?: File[]; title?: string }) => Promise<void>;
    };
    if (!isFileSystemAccessSupported() && nav.canShare && nav.share && nav.canShare({ files: [file] })) {
      await nav.share({ files: [file], title: safeName });
      return 'shared';
    }
  } catch (err: unknown) {
    const e = err as { name?: string };
    if (e?.name === 'AbortError') {
      return 'shared';
    }
  }
  downloadWorkbookBuffer(buffer, safeName);
  return 'downloaded';
}
