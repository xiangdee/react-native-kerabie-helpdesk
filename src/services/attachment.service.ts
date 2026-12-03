import { ApiService } from './api.service';

export interface PickedFile {
  uri: string;
  name: string;
  mimeType: string;
  size?: number;
}

export interface UploadedAttachment {
  /** S3 object key — the attachment is private (see chat-attachment.queue.ts),
   *  so there's no plain fetchable URL at this point. The server resolves a
   *  signed URL on every read once the message has been sent. */
  key: string;
  fileName: string;
  mimeType: string;
}

// Mirrors attachment-validation.util.ts on the backend — kept in sync
// manually since this SDK can't import server code.
const ALLOWED_MIME = new Set([
  'image/jpeg', 'image/png', 'image/gif', 'image/webp',
  // The library picker now asks iOS for a Compatible (JPEG) copy, but a Files/document pick still hands over the
  // original — the server converts these to JPEG on receipt (chat-attachment.queue.ts).
  'image/heic', 'image/heif',
  'application/pdf', 'text/plain', 'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/zip',
]);
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024; // 25 MB — matches MAX_ATTACHMENT_BYTES server-side

// Phones and Android label a file with whatever their own system calls it, so a good JPEG, zip or CSV can arrive as a
// type that is not on the list. Mirrors normalizeMime in the backend's attachment-validation.util.ts (the server checks
// again).
const MIME_ALIASES: Record<string, string> = {
  'image/jpg': 'image/jpeg', 'image/pjpeg': 'image/jpeg', 'image/x-png': 'image/png',
  'application/x-zip-compressed': 'application/zip', 'application/x-zip': 'application/zip', 'multipart/x-zip': 'application/zip',
  'text/comma-separated-values': 'text/csv', 'text/x-csv': 'text/csv', 'application/csv': 'text/csv', 'application/x-csv': 'text/csv',
};
const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', jpe: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
  heic: 'image/heic', heics: 'image/heic', heif: 'image/heif', heifs: 'image/heif',
  pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', zip: 'application/zip',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
const GENERIC_MIME = new Set(['', 'application/octet-stream', 'binary/octet-stream', 'application/unknown']);

export function normalizeMime(reported: string | undefined, fileName: string | undefined): string {
  const base = (reported ?? '').split(';')[0].trim().toLowerCase();
  if (GENERIC_MIME.has(base)) return MIME_BY_EXTENSION[(fileName ?? '').split('.').pop()?.toLowerCase() ?? ''] ?? base;
  return MIME_ALIASES[base] ?? base;
}

/** What to tell the person about a file that cannot be sent, in words that say what to do. */
export function unsupportedTypeMessage(fileName: string | undefined, mimeType: string): string {
  const ext = (fileName ?? '').includes('.') ? `.${(fileName ?? '').split('.').pop()?.toLowerCase()}` : '';
  const what = ext ? `${ext} files` : mimeType ? `"${mimeType}" files` : 'That kind of file';
  return `${what} can't be sent here. You can send images, PDF, Word, Excel, PowerPoint, CSV, TXT or ZIP files.`;
}

export const AttachmentService = {
  /**
   * Opens the native image library. Returns null if the user cancels or
   * denies permission. Throws if expo-image-picker isn't installed — it's
   * an optional peer dep (see package.json), only needed by apps that use
   * attachments.
   */
  async pickImage(): Promise<PickedFile | null> {
    const ImagePicker = await import('expo-image-picker').catch(() => null);
    if (!ImagePicker) {
      throw new Error('expo-image-picker is not installed — add it to your app to enable image attachments');
    }

    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return null;

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.8,
      // iPhones store photos as HEIC, which this SDK's allowlist rejects client-side (no request ever reaches the
      // server, hence no server-side error). "Compatible" makes iOS hand back a JPEG instead of the original HEIC.
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    if (result.canceled || !result.assets?.[0]) return null;

    const asset = result.assets[0];
    return {
      uri: asset.uri,
      name: asset.fileName ?? `photo_${Date.now()}.jpg`,
      mimeType: asset.mimeType ?? 'image/jpeg',
      size: asset.fileSize,
    };
  },

  /**
   * Opens the native document picker (any file type). Returns null if the
   * user cancels. Throws if expo-document-picker isn't installed.
   */
  async pickDocument(): Promise<PickedFile | null> {
    const DocumentPicker = await import('expo-document-picker').catch(() => null);
    if (!DocumentPicker) {
      throw new Error('expo-document-picker is not installed — add it to your app to enable document attachments');
    }

    const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
    if (result.canceled || !result.assets?.[0]) return null;

    const asset = result.assets[0];
    return {
      uri: asset.uri,
      name: asset.name,
      mimeType: asset.mimeType ?? 'application/octet-stream',
      size: asset.size,
    };
  },

  /**
   * Validates, uploads (enqueues on the backend's chat-attachment queue —
   * see chat-attachment.queue.ts), and polls until the S3 write finishes.
   * Sends multipart/form-data with {uri, name, type} as the file part — RN's
   * fetch streams this straight from disk, so the file is never loaded into
   * JS memory as a base64 string (unlike a JSON body, which would need
   * that, plus ~33% extra bytes on the wire for the base64 encoding).
   */
  async uploadAndPoll(file: PickedFile): Promise<UploadedAttachment> {
    if (file.size && file.size > MAX_ATTACHMENT_BYTES) {
      throw new Error(`File is too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Maximum is 25 MB.`);
    }
    const mimeType = normalizeMime(file.mimeType, file.name);
    if (!ALLOWED_MIME.has(mimeType)) {
      throw new Error(unsupportedTypeMessage(file.name, mimeType));
    }

    const form = new FormData();
    // React Native's FormData accepts this {uri, name, type} shape as a
    // file part — it is not a real Blob/File, so it's typed as `any` here.
    form.append('file', { uri: file.uri, name: file.name, type: mimeType } as any);

    const { jobId } = await ApiService.postForm<{ jobId: string }>('/public/widget/attachment', form);

    return pollJob(jobId);
  },
};

async function pollJob(jobId: string): Promise<UploadedAttachment> {
  const POLL_INTERVAL_MS = 700;
  const POLL_TIMEOUT_MS = 30_000;
  const startedAt = Date.now();

  while (Date.now() - startedAt < POLL_TIMEOUT_MS) {
    const job = await ApiService.get<{ status: string; result?: UploadedAttachment; error?: string }>(
      `/public/widget/attachment/${jobId}`,
    );

    if (job.status === 'succeeded' && job.result) return job.result;
    if (job.status === 'failed') throw new Error(job.error || 'Upload processing failed');

    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }
  throw new Error('Upload timed out');
}
