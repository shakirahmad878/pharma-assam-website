/**
 * RepPulse Supabase Cloud Storage Engine (Mobile Edition)
 * -------------------------------------------------------
 * Handles authenticated, deterministic, idempotent binary uploads of Start Work
 * selfies to the private Supabase Storage bucket 'attendance-photos'.
 */

import * as FileSystem from 'expo-file-system';
import { SUPABASE_CONFIG, isSupabaseConfigured } from '../../config/supabase';
import { AuthService } from '../authService';

export const ATTENDANCE_PHOTO_BUCKET = 'attendance-photos';
const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB bucket limit
const UPLOAD_TIMEOUT_MS = 25000;

export type StorageErrorCategory =
  | 'NO_NETWORK'
  | 'TIMEOUT'
  | 'AUTH_ERROR'
  | 'PERMISSION_DENIED'
  | 'STORAGE_ERROR'
  | 'INVALID_FILE'
  | 'SERVER_ERROR';

export interface AttendancePhotoUploadResult {
  success: boolean;
  bucket: string;
  path?: string;
  uploadedAt?: string;
  error?: string;
  errorCategory?: StorageErrorCategory;
  retryable?: boolean;
}

export interface SelfieUploadResult {
  success: boolean;
  publicUrl?: string;
  path?: string;
  bucket?: string;
  error?: string;
  errorCategory?: StorageErrorCategory;
  retryable?: boolean;
}

function sanitizeSegment(value: string, fallback: string): string {
  const cleaned = (value || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return cleaned || fallback;
}

export function buildAttendancePhotoPath(employeeId: string, attendanceId: string): string {
  const safeEmployeeId = sanitizeSegment(employeeId, 'unknown_emp');
  const safeAttendanceId = sanitizeSegment(attendanceId, 'unknown_att');
  return `attendance/${safeEmployeeId}/${safeAttendanceId}/start-work.jpg`;
}

function detectMimeAndExtension(localUri: string): { valid: boolean; mimeType: string } {
  const clean = (localUri || '').split('?')[0].toLowerCase();
  if (clean.endsWith('.png')) return { valid: true, mimeType: 'image/png' };
  if (clean.endsWith('.webp')) return { valid: true, mimeType: 'image/webp' };
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return { valid: true, mimeType: 'image/jpeg' };
  return { valid: false, mimeType: 'image/jpeg' };
}

function decodeBase64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const lookup = new Uint8Array(256);
  for (let i = 0; i < chars.length; i++) {
    lookup[chars.charCodeAt(i)] = i;
  }

  const len = clean.length;
  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;

  const outLen = (len * 3) / 4 - padding;
  const bytes = new Uint8Array(outLen);
  let p = 0;

  for (let i = 0; i < len; i += 4) {
    const e1 = lookup[clean.charCodeAt(i)];
    const e2 = lookup[clean.charCodeAt(i + 1)];
    const e3 = lookup[clean.charCodeAt(i + 2)];
    const e4 = lookup[clean.charCodeAt(i + 3)];

    const n = (e1 << 18) | (e2 << 12) | (e3 << 6) | e4;
    if (p < outLen) bytes[p++] = (n >> 16) & 0xff;
    if (p < outLen) bytes[p++] = (n >> 8) & 0xff;
    if (p < outLen) bytes[p++] = n & 0xff;
  }

  return bytes;
}

export class SupabaseStorageService {
  private static async checkObjectExists(objectPath: string, token: string): Promise<boolean> {
    try {
      const res = await fetch(
        `${SUPABASE_CONFIG.url}/storage/v1/object/${ATTENDANCE_PHOTO_BUCKET}/${objectPath}`,
        {
          method: 'HEAD',
          headers: {
            apikey: SUPABASE_CONFIG.apiKey,
            Authorization: `Bearer ${token}`,
          },
        }
      );
      return res.ok;
    } catch {
      return false;
    }
  }

  private static async performBinaryUpload(
    objectPath: string,
    bytes: Uint8Array,
    mimeType: string,
    token: string
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);
    try {
      return await fetch(
        `${SUPABASE_CONFIG.url}/storage/v1/object/${ATTENDANCE_PHOTO_BUCKET}/${objectPath}`,
        {
          method: 'POST',
          headers: {
            apikey: SUPABASE_CONFIG.apiKey,
            Authorization: `Bearer ${token}`,
            'Content-Type': mimeType,
            'x-upsert': 'true',
          },
          body: bytes as any,
          signal: controller.signal,
        }
      );
    } finally {
      clearTimeout(timer);
    }
  }

  public static async uploadAttendancePhoto(params: {
    localUri: string;
    employeeId: string;
    attendanceId: string;
  }): Promise<AttendancePhotoUploadResult> {
    if (!params.localUri || !params.localUri.startsWith('file://')) {
      return {
        success: false,
        bucket: ATTENDANCE_PHOTO_BUCKET,
        error: 'Invalid local file URI for attendance photo.',
        errorCategory: 'INVALID_FILE',
        retryable: false,
      };
    }

    if (!isSupabaseConfigured()) {
      return {
        success: false,
        bucket: ATTENDANCE_PHOTO_BUCKET,
        error: 'Supabase is not configured.',
        errorCategory: 'NO_NETWORK',
        retryable: true,
      };
    }

    const { valid, mimeType } = detectMimeAndExtension(params.localUri);
    if (!valid) {
      return {
        success: false,
        bucket: ATTENDANCE_PHOTO_BUCKET,
        error: 'Unsupported image format. Expected .jpg, .jpeg, .png, or .webp.',
        errorCategory: 'INVALID_FILE',
        retryable: false,
      };
    }

    const user = AuthService.getCurrentUser();
    const authoritativeEmployeeId = user?.id || params.employeeId;
    if (!authoritativeEmployeeId) {
      return {
        success: false,
        bucket: ATTENDANCE_PHOTO_BUCKET,
        error: 'Authenticated employee identity is required.',
        errorCategory: 'AUTH_ERROR',
        retryable: true,
      };
    }

    const objectPath = buildAttendancePhotoPath(authoritativeEmployeeId, params.attendanceId);
    console.log('[Storage] Start Work photo upload started');
    console.log(`[Storage] bucket=${ATTENDANCE_PHOTO_BUCKET}`);
    console.log(`[Storage] path=${objectPath}`);

    try {
      const info = await FileSystem.getInfoAsync(params.localUri);
      if (!info.exists) {
        return {
          success: false,
          bucket: ATTENDANCE_PHOTO_BUCKET,
          error: 'Local photo file no longer exists on device.',
          errorCategory: 'INVALID_FILE',
          retryable: false,
        };
      }
      if (typeof (info as any).size === 'number' && ((info as any).size <= 0 || (info as any).size > MAX_PHOTO_BYTES)) {
        return {
          success: false,
          bucket: ATTENDANCE_PHOTO_BUCKET,
          error: 'Photo file size is invalid or exceeds 5 MB limit.',
          errorCategory: 'INVALID_FILE',
          retryable: false,
        };
      }

      let token = await AuthService.getAccessToken();
      if (!token) {
        token = await AuthService.refreshSession();
      }
      if (!token) {
        return {
          success: false,
          bucket: ATTENDANCE_PHOTO_BUCKET,
          error: 'Authentication session missing or expired.',
          errorCategory: 'AUTH_ERROR',
          retryable: true,
        };
      }

      // Idempotency check: if canonical object already exists, reuse it without duplicate upload
      const alreadyExists = await this.checkObjectExists(objectPath, token);
      if (alreadyExists) {
        const uploadedAt = new Date().toISOString();
        console.log('[Storage] existing canonical object verified; treating upload as successful');
        return {
          success: true,
          bucket: ATTENDANCE_PHOTO_BUCKET,
          path: objectPath,
          uploadedAt,
        };
      }

      const base64Data = await FileSystem.readAsStringAsync(params.localUri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      if (!base64Data) {
        return {
          success: false,
          bucket: ATTENDANCE_PHOTO_BUCKET,
          error: 'Unable to read local photo bytes.',
          errorCategory: 'INVALID_FILE',
          retryable: false,
        };
      }

      const bytes = decodeBase64ToUint8Array(base64Data);
      if (bytes.byteLength <= 0 || bytes.byteLength > MAX_PHOTO_BYTES) {
        return {
          success: false,
          bucket: ATTENDANCE_PHOTO_BUCKET,
          error: 'Decoded photo size is invalid or exceeds 5 MB limit.',
          errorCategory: 'INVALID_FILE',
          retryable: false,
        };
      }

      let res = await this.performBinaryUpload(objectPath, bytes, mimeType, token);

      // Single-shot auth refresh retry on 401
      if (res.status === 401) {
        const refreshedToken = await AuthService.refreshSession();
        if (refreshedToken) {
          res = await this.performBinaryUpload(objectPath, bytes, mimeType, refreshedToken);
        }
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        if (res.status === 401) {
          return {
            success: false,
            bucket: ATTENDANCE_PHOTO_BUCKET,
            error: `Authentication failed (HTTP 401): ${errText}`,
            errorCategory: 'AUTH_ERROR',
            retryable: true,
          };
        }
        if (res.status === 403) {
          return {
            success: false,
            bucket: ATTENDANCE_PHOTO_BUCKET,
            error: `Storage permission denied (HTTP 403): ${errText}`,
            errorCategory: 'PERMISSION_DENIED',
            retryable: false,
          };
        }
        if (res.status >= 500) {
          return {
            success: false,
            bucket: ATTENDANCE_PHOTO_BUCKET,
            error: `Storage server error (HTTP ${res.status}): ${errText}`,
            errorCategory: 'SERVER_ERROR',
            retryable: true,
          };
        }
        return {
          success: false,
          bucket: ATTENDANCE_PHOTO_BUCKET,
          error: `Storage error (HTTP ${res.status}): ${errText}`,
          errorCategory: 'STORAGE_ERROR',
          retryable: false,
        };
      }

      const uploadedAt = new Date().toISOString();
      console.log('[Storage] upload successful');
      return {
        success: true,
        bucket: ATTENDANCE_PHOTO_BUCKET,
        path: objectPath,
        uploadedAt,
      };
    } catch (err: any) {
      const isTimeout = err?.name === 'AbortError';
      return {
        success: false,
        bucket: ATTENDANCE_PHOTO_BUCKET,
        error: err?.message || (isTimeout ? 'Upload timed out' : 'Network failure'),
        errorCategory: isTimeout ? 'TIMEOUT' : 'NO_NETWORK',
        retryable: true,
      };
    }
  }

  public static async cleanupLocalPhoto(localUri?: string | null): Promise<boolean> {
    if (!localUri || !localUri.startsWith('file://')) return false;
    try {
      await FileSystem.deleteAsync(localUri, { idempotent: true });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Backward-compatible wrapper: NEVER returns a local file:// URI as a successful URL.
   */
  public static async uploadAttendanceSelfie(params: {
    localUri: string;
    employeeCode: string;
    date: string;
    attendanceId?: string;
  }): Promise<SelfieUploadResult> {
    const empId = AuthService.getCurrentUser()?.id || params.employeeCode;
    const attId = params.attendanceId || `att_${sanitizeSegment(params.employeeCode, 'mr')}_${params.date}`;
    const res = await this.uploadAttendancePhoto({
      localUri: params.localUri,
      employeeId: empId,
      attendanceId: attId,
    });
    return {
      success: res.success,
      bucket: res.bucket,
      path: res.path,
      error: res.error,
      errorCategory: res.errorCategory,
      retryable: res.retryable,
    };
  }
}
