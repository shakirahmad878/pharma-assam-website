import { AppState, AppStateStatus } from 'react-native';
import { SUPABASE_CONFIG, isSupabaseConfigured } from '../config/supabase';
import { AuthService } from './authService';
import { StorageService } from './storageService';

export type NotificationPriority = 'NORMAL' | 'IMPORTANT' | 'URGENT';

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  notificationType: string;
  priority: NotificationPriority;
  createdBy: string;
  createdAt: string;
  scheduledAt: string;
  expiresAt?: string | null;
  isActive: boolean;
  targetType: string;
  isRead: boolean;
  readAt?: string | null;
  readSyncStatus?: 'SYNCED' | 'PENDING' | 'FAILED';
  lastError?: string;
}

interface QueuedNotificationRead {
  notificationId: string;
  employeeId: string;
  readAt: string;
  status: 'PENDING' | 'SYNCED' | 'FAILED';
  retryCount: number;
  lastError?: string;
}

type NotificationListener = (items: NotificationItem[], unreadCount: number) => void;

const CACHE_PREFIX = '@REPPULSE_NOTIFICATIONS_CACHE_V1_';
const READ_QUEUE_PREFIX = '@REPPULSE_NOTIFICATION_READS_QUEUE_V1_';

export class NotificationService {
  private static items: NotificationItem[] = [];
  private static listeners: NotificationListener[] = [];
  private static ws: WebSocket | null = null;
  private static heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private static reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private static appStateSub: { remove: () => void } | null = null;
  private static activeSubscribers = 0;
  private static isConnecting = false;
  private static activeEmployeeRef: string | null = null;
  private static refCounter = 1;
  private static isSyncingReads = false;

  private static getEmployeeCacheSuffix(): string {
    const user = AuthService.getCurrentUser();
    const ref = (user?.employeeCode || user?.id || 'anon').trim().toLowerCase();
    return ref;
  }

  private static getCacheKey(): string {
    return `${CACHE_PREFIX}${this.getEmployeeCacheSuffix()}`;
  }

  private static getReadQueueKey(): string {
    return `${READ_QUEUE_PREFIX}${this.getEmployeeCacheSuffix()}`;
  }

  private static getCanonicalEmployeeId(): string | null {
    const user = AuthService.getCurrentUser();
    if (!user) return null;
    return user.id || (user.employeeCode ? `usr-${user.employeeCode.toLowerCase()}` : null);
  }

  private static notify(): void {
    const unread = this.items.filter((n) => !n.isRead).length;
    this.listeners.forEach((l) => {
      try {
        l([...this.items], unread);
      } catch {}
    });
  }

  public static subscribe(listener: NotificationListener): () => void {
    this.listeners.push(listener);
    const unread = this.items.filter((n) => !n.isRead).length;
    listener([...this.items], unread);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  public static getCachedUnreadCount(): number {
    return this.items.filter((n) => !n.isRead).length;
  }

  private static async getAuthHeaders(): Promise<Record<string, string> | null> {
    if (!isSupabaseConfigured()) return null;
    const token = await AuthService.getAccessToken();
    if (!token) return null;
    return {
      apikey: SUPABASE_CONFIG.apiKey,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
  }

  private static async postNotificationRead(
    q: QueuedNotificationRead,
    headers: Record<string, string>
  ): Promise<Response> {
    return await fetch(`${SUPABASE_CONFIG.url}/rest/v1/notification_reads`, {
      method: 'POST',
      headers: {
        ...headers,
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify({
        notification_id: q.notificationId,
        employee_id: q.employeeId,
        read_at: q.readAt,
      }),
    });
  }

  private static async applyReadResponse(
    q: QueuedNotificationRead,
    res: Response
  ): Promise<boolean> {
    if (res.ok) {
      q.status = 'SYNCED';
      delete q.lastError;
      return true;
    }
    if (res.status === 401) {
      q.status = 'PENDING';
      q.lastError = 'Session expired; awaiting re-authentication';
      return true;
    }
    if (res.status >= 500 && res.status < 600) {
      q.retryCount += 1;
      q.lastError = `Server error (HTTP ${res.status})`;
      q.status = q.retryCount >= 3 ? 'FAILED' : 'PENDING';
      return true;
    }
    // Permanent 4xx / RLS / validation failure: mark FAILED, do not retry indefinitely
    let errText = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      if (body?.message) errText = body.message;
    } catch {}
    q.status = 'FAILED';
    q.lastError = errText;
    return true;
  }

  public static async syncPendingReads(): Promise<void> {
    if (this.isSyncingReads) return;
    let activeHeaders = await this.getAuthHeaders();
    if (!activeHeaders) return;

    this.isSyncingReads = true;
    let didRefreshSession = false;
    try {
      const queueKey = this.getReadQueueKey();
      const queue = await StorageService.getItem<QueuedNotificationRead[]>(queueKey, []);
      let changed = false;

      for (const q of queue) {
        if (q.status === 'SYNCED' || q.status === 'FAILED') continue;

        try {
          let res = await this.postNotificationRead(q, activeHeaders);

          if (res.status === 401 && !didRefreshSession) {
            didRefreshSession = true;
            const refreshedToken = await AuthService.refreshSession();
            if (refreshedToken) {
              activeHeaders = {
                ...activeHeaders,
                Authorization: `Bearer ${refreshedToken}`,
              };
              res = await this.postNotificationRead(q, activeHeaders);
            }
          }

          if (await this.applyReadResponse(q, res)) {
            changed = true;
          }
        } catch (err: any) {
          q.retryCount += 1;
          q.lastError = err?.message || 'Network error';
          q.status = 'PENDING';
          changed = true;
        }
      }

      if (changed) {
        await StorageService.setItem(queueKey, queue);
      }
    } finally {
      this.isSyncingReads = false;
    }
  }

  public static async fetchNotifications(): Promise<NotificationItem[]> {
    const user = AuthService.getCurrentUser();
    if (!user) {
      this.activeEmployeeRef = null;
      this.items = [];
      this.notify();
      return [];
    }

    const currentEmployeeRef = this.getEmployeeCacheSuffix();
    if (this.activeEmployeeRef && this.activeEmployeeRef !== currentEmployeeRef) {
      this.items = [];
      this.notify();
    }
    this.activeEmployeeRef = currentEmployeeRef;

    const cacheKey = this.getCacheKey();
    const queueKey = this.getReadQueueKey();

    await this.syncPendingReads().catch(() => {});
    const pendingQueue = await StorageService.getItem<QueuedNotificationRead[]>(queueKey, []);
    const pendingReadMap = new Map<string, QueuedNotificationRead>();
    pendingQueue.forEach((q) => {
      if (q.status === 'PENDING' || q.status === 'SYNCED') {
        pendingReadMap.set(q.notificationId, q);
      }
    });

    const headers = await this.getAuthHeaders();
    if (!headers) {
      const cached = await StorageService.getItem<NotificationItem[]>(cacheKey, []);
      this.items = cached.map((item) => {
        const queued = pendingReadMap.get(item.id);
        return queued ? { ...item, isRead: true, readAt: queued.readAt, readSyncStatus: queued.status } : item;
      });
      this.notify();
      return [...this.items];
    }

    try {
      const fetchPair = async (hdrs: Record<string, string>) =>
        await Promise.all([
          fetch(`${SUPABASE_CONFIG.url}/rest/v1/notifications?order=scheduled_at.desc,created_at.desc`, {
            method: 'GET',
            headers: hdrs,
          }),
          fetch(`${SUPABASE_CONFIG.url}/rest/v1/notification_reads?select=notification_id,read_at`, {
            method: 'GET',
            headers: hdrs,
          }),
        ]);

      let [notifRes, readsRes] = await fetchPair(headers);

      if (notifRes.status === 401) {
        const refreshedToken = await AuthService.refreshSession();
        if (refreshedToken) {
          const refreshedHeaders = {
            ...headers,
            Authorization: `Bearer ${refreshedToken}`,
          };
          [notifRes, readsRes] = await fetchPair(refreshedHeaders);
        }
      }

      if (!notifRes.ok) {
        throw new Error(`Notifications fetch failed (HTTP ${notifRes.status})`);
      }

      const rawNotifs = await notifRes.json();
      const rawReads = readsRes.ok ? await readsRes.json() : [];

      const serverReadMap = new Map<string, string>();
      if (Array.isArray(rawReads)) {
        rawReads.forEach((r: any) => {
          if (r?.notification_id) {
            serverReadMap.set(r.notification_id, r.read_at);
          }
        });
      }

      const mapped: NotificationItem[] = (Array.isArray(rawNotifs) ? rawNotifs : []).map((n: any) => {
        const serverReadAt = serverReadMap.get(n.id);
        const queuedRead = pendingReadMap.get(n.id);
        const isRead = Boolean(serverReadAt || queuedRead);
        return {
          id: n.id,
          title: n.title,
          message: n.message,
          notificationType: n.notification_type || 'ANNOUNCEMENT',
          priority: (n.priority || 'NORMAL') as NotificationPriority,
          createdBy: n.created_by,
          createdAt: n.created_at,
          scheduledAt: n.scheduled_at,
          expiresAt: n.expires_at || null,
          isActive: Boolean(n.is_active),
          targetType: n.target_type || 'ALL',
          isRead,
          readAt: serverReadAt || queuedRead?.readAt || null,
          readSyncStatus: serverReadAt ? 'SYNCED' : queuedRead?.status,
        };
      });

      this.items = mapped;
      await StorageService.setItem(cacheKey, mapped);
      this.notify();
      return [...this.items];
    } catch (err) {
      console.warn('[NotificationService] fetchNotifications fallback to cache:', err);
      const cached = await StorageService.getItem<NotificationItem[]>(cacheKey, []);
      this.items = cached.map((item) => {
        const queued = pendingReadMap.get(item.id);
        return queued ? { ...item, isRead: true, readAt: queued.readAt, readSyncStatus: queued.status } : item;
      });
      this.notify();
      return [...this.items];
    }
  }

  public static async fetchUnreadCount(): Promise<number> {
    const list = await this.fetchNotifications();
    return list.filter((n) => !n.isRead).length;
  }

  public static async refreshNotifications(): Promise<NotificationItem[]> {
    return await this.fetchNotifications();
  }

  public static async markNotificationRead(notificationId: string): Promise<void> {
    const empId = this.getCanonicalEmployeeId();
    if (!empId || !notificationId) return;

    const nowIso = new Date().toISOString();
    const cacheKey = this.getCacheKey();
    const queueKey = this.getReadQueueKey();

    // Update local state & cache immediately
    this.items = this.items.map((item) =>
      item.id === notificationId
        ? { ...item, isRead: true, readAt: item.readAt || nowIso, readSyncStatus: 'PENDING' }
        : item
    );
    await StorageService.setItem(cacheKey, this.items);
    this.notify();

    // Enqueue read receipt
    const queue = await StorageService.getItem<QueuedNotificationRead[]>(queueKey, []);
    const existingIdx = queue.findIndex((q) => q.notificationId === notificationId);
    const entry: QueuedNotificationRead = {
      notificationId,
      employeeId: empId,
      readAt: nowIso,
      status: 'PENDING',
      retryCount: 0,
    };
    if (existingIdx >= 0) {
      if (queue[existingIdx].status === 'SYNCED') return;
      queue[existingIdx] = entry;
    } else {
      queue.unshift(entry);
    }
    await StorageService.setItem(queueKey, queue);

    await this.syncPendingReads();

    // Reflect updated sync status from queue
    const updatedQueue = await StorageService.getItem<QueuedNotificationRead[]>(queueKey, []);
    const finalItem = updatedQueue.find((q) => q.notificationId === notificationId);
    if (finalItem) {
      this.items = this.items.map((item) =>
        item.id === notificationId
          ? {
              ...item,
              isRead: finalItem.status !== 'FAILED',
              readSyncStatus: finalItem.status,
              lastError: finalItem.lastError,
            }
          : item
      );
      await StorageService.setItem(cacheKey, this.items);
      this.notify();
    }
  }

  private static closeRealtimeResources(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      const socket = this.ws;
      this.ws = null;
      try {
        socket.onopen = null;
        socket.onmessage = null;
        socket.onclose = null;
        socket.onerror = null;
        socket.close();
      } catch {}
    }
    if (this.appStateSub) {
      this.appStateSub.remove();
      this.appStateSub = null;
    }
  }

  public static resetSession(): void {
    this.activeSubscribers = 0;
    this.isConnecting = false;
    this.activeEmployeeRef = null;
    this.items = [];
    this.closeRealtimeResources();
    this.notify();
  }

  public static subscribeToRealtime(): void {
    const user = AuthService.getCurrentUser();
    const currentEmployeeRef = user ? this.getEmployeeCacheSuffix() : null;
    if (this.activeEmployeeRef && currentEmployeeRef && this.activeEmployeeRef !== currentEmployeeRef) {
      this.items = [];
      this.closeRealtimeResources();
      this.isConnecting = false;
      this.notify();
    }
    if (currentEmployeeRef) {
      this.activeEmployeeRef = currentEmployeeRef;
    }

    this.activeSubscribers += 1;

    if (!this.appStateSub) {
      this.appStateSub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
        if (nextState === 'active') {
          this.refreshNotifications().catch(() => {});
          if (!this.ws && !this.isConnecting) {
            this.connectWebSocket();
          }
        }
      });
    }

    if (this.ws || this.isConnecting) return;
    this.connectWebSocket();
  }

  public static unsubscribeFromRealtime(): void {
    this.activeSubscribers = Math.max(0, this.activeSubscribers - 1);
    if (this.activeSubscribers > 0) return;
    this.closeRealtimeResources();
  }

  private static async connectWebSocket(): Promise<void> {
    if (this.ws || this.isConnecting || !isSupabaseConfigured() || this.activeSubscribers <= 0) return;

    const user = AuthService.getCurrentUser();
    if (!user) return;
    const connectingForEmployee = this.getEmployeeCacheSuffix();
    this.activeEmployeeRef = connectingForEmployee;
    this.isConnecting = true;

    try {
      const token = await AuthService.getAccessToken();
      if (
        !token ||
        this.ws ||
        this.activeSubscribers <= 0 ||
        this.activeEmployeeRef !== connectingForEmployee
      ) {
        return;
      }

      const wsBase = SUPABASE_CONFIG.url.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
      const wsUrl = `${wsBase}/realtime/v1/websocket?apikey=${encodeURIComponent(SUPABASE_CONFIG.apiKey)}&vsn=1.0.0`;

      const socket = new WebSocket(wsUrl);
      this.ws = socket;

      socket.onopen = () => {
        if (this.ws !== socket) return;
        const joinRef = String(this.refCounter++);
        socket.send(
          JSON.stringify({
            topic: 'realtime:public:notifications',
            event: 'phx_join',
            payload: {
              config: {
                broadcast: { self: false },
                presence: { key: '' },
                postgres_changes: [
                  { event: '*', schema: 'public', table: 'notifications' },
                ],
              },
              access_token: token,
            },
            ref: joinRef,
          })
        );

        if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = setInterval(() => {
          if (this.ws === socket && socket.readyState === 1) {
            socket.send(
              JSON.stringify({
                topic: 'phoenix',
                event: 'heartbeat',
                payload: {},
                ref: String(this.refCounter++),
              })
            );
          }
        }, 25000);
      };

      socket.onmessage = (event) => {
        if (this.ws !== socket) return;
        try {
          const msg = JSON.parse(event.data);
          if (msg?.event === 'postgres_changes') {
            this.fetchNotifications().catch(() => {});
          }
        } catch {}
      };

      socket.onclose = () => {
        if (this.ws !== socket) return;
        this.ws = null;
        if (this.heartbeatTimer) {
          clearInterval(this.heartbeatTimer);
          this.heartbeatTimer = null;
        }
        if (this.activeSubscribers > 0) {
          if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
          this.reconnectTimer = setTimeout(() => {
            this.connectWebSocket();
          }, 5000);
        }
      };

      socket.onerror = () => {
        // Handled by onclose reconnect
      };
    } catch {
      this.ws = null;
    } finally {
      this.isConnecting = false;
    }
  }
}
