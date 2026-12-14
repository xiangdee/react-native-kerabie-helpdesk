import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Modal, Platform, View } from 'react-native';
import {
  KerAbieContextValue,
  KerAbieProviderProps,
  KerAttachment,
  KerChatContext,
  KerChatSettings,
  KerConversation, KerConversationSummary,
  KerLinkPreview,
  KerGuidedGreeting,
  KerMessage,
  KerNavigationRoute,
  KerPushProvider,
  KerTheme,
  KerUser,
} from '../types';
import { KerAbieContext } from './KerAbieContext';
import { ApiService } from '../services/api.service';
import { socketService } from '../services/socket.service';
import { tonalEnd } from '../theme/tonalEnd';
import { StorageService } from '../services/storage.service';
import { NotificationService, expoNotificationAdapter } from '../services/notification.service';
import { KerAbieDeepLinkService } from '../services/deeplink.service';
import { WidgetShell } from '../components/WidgetShell';
import { SdkErrorBoundary } from '../components/SdkErrorBoundary';
import { installGlobalErrorHandlers, reportError } from '../services/errorReporter';
import { useAgentUi } from '../agent/AgentUi';
import { CampaignBanner } from '../components/CampaignBanner';
import { contextMessage } from './contextMessage';
import { personOf, sessionIsOthers } from './person';
import { useCampaignTriggers } from '../hooks/useCampaignTriggers';
import { DEFAULT_PRIMARY_COLOR, DEFAULT_SECONDARY_COLOR } from '../theme/palette';

function generateSessionId(): string {
  return 'ks_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

// The server's wire format (chat-cache.service.ts CachedMessage) uses
// senderRole ('agent' | 'customer'), not this SDK's senderType
// ('visitor' | 'agent' | 'bot') — without this mapping, every incoming
// real message had senderType === undefined: an agent's own reply would
// render fine by accident (isVisitor false either way), but a visitor's
// OWN message would flip from "mine" to "theirs" styling the moment the
// server echo replaced the optimistic bubble, and a bot reply lost its
// distinct avatar (AI replies are sent as senderRole: 'agent' with
// metadata.source === 'ai', not a real 'bot' role at the wire level).
function mapIncomingMessage(raw: any): KerMessage {
  const senderType: KerMessage['senderType'] =
    raw.senderRole === 'customer' ? 'visitor' : raw.metadata?.source === 'ai' || raw.metadata?.source === 'guided' ? 'bot' : 'agent';
  return { ...raw, senderType };
}

const DEFAULT_THEME: Required<KerTheme> = {
  primaryColor: DEFAULT_PRIMARY_COLOR,
  secondaryColor: DEFAULT_SECONDARY_COLOR,
  colorType: 'gradient',
  borderRadius: 'medium',
  mode: 'light',
  // Neutrals left unset so they come from the light/dark palette
  // (theme/palette.ts) — a developer can still pin them via `theme`.
  backgroundColor: undefined as any,
  textColor: undefined as any,
  // Left unset so the floating button and visitor bubble follow the org's
  // dashboard primaryColor/gradient — a hardcoded default here always won
  // over the remote primaryColor. A developer can still pin them via `theme`.
  bubbleColor: undefined as any,
  bubbleIcon: undefined as any,
  bubbleSize: 56,
  bubbleIconSize: 28,
  fontFamily: undefined as any,
  agentBubbleColor: undefined as any,
  userBubbleColor: undefined as any,
  chatbotAvatarUrl: undefined as any,
};

function newConversationState(id: number): KerConversation {
  const now = new Date().toISOString();
  return { id, status: 'open', unreadCount: 0, createdAt: now, updatedAt: now };
}

export function KerAbieProvider({
  widgetKey,
  appName = '',
  appVersion = '0.0.0',
  appBuild = '',
  openMode = 'modal',
  user: initialUser,
  theme: themeProp,
  position = 'bottom-right',
  offset = {},
  agent,
  defaultOpen = false,
  hideFloatingButton = false,
  onNavigate,
  onOpenChat,
  onCloseChat,
  screen,
  onOpenKnowledgeBase,
  callAction,
  notifications,
  chatSettings,
  children,
}: KerAbieProviderProps) {
  // The AI agent in the chat: the app's screens are drawn inside the chat window, and its answers go back over the socket.
  const agentUi = useAgentUi(agent?.ui);
  const agentRef = useRef(agent);
  agentRef.current = agent;
  const agentHandlersRef = useRef(agentUi.handlers);
  agentHandlersRef.current = agentUi.handlers;
  const dismissAgentUiRef = useRef(agentUi.dismiss);
  dismissAgentUiRef.current = agentUi.dismiss;
  const hasAgent = !!agent;

  useEffect(() => {
    if (!hasAgent) {
      socketService.setAgentSource(null);
      return;
    }
    socketService.setAgentSource(async () => {
      const current = agentRef.current;
      const userToken = (await current?.getUserToken?.()) || undefined;
      const appActions = Object.entries(current?.actions ?? {}).map(([name, a]) => ({ name, description: a.description, ...(a.parameters ? { parameters: a.parameters } : {}) }));
      return { userToken, uiTools: Object.keys(agentHandlersRef.current), appActions };
    });
    const off = socketService.on('agent_request', async (req: { requestId: string; kind: 'ui' | 'action'; name: string; args: Record<string, any> }) => {
      try {
        // The agent has moved on to doing something: a list or question the customer answered by voice is no longer wanted.
        if (req.kind === 'action') dismissAgentUiRef.current();
        const run = req.kind === 'ui'
          ? (agentHandlersRef.current as Record<string, ((p: unknown) => Promise<unknown>) | undefined>)[req.name]
          : agentRef.current?.actions?.[req.name]?.run;
        if (!run) throw new Error('not available');
        const answer = await run(req.args ?? {});
        socketService.answerAgent(req.requestId, typeof answer === 'string' ? answer : JSON.stringify(answer));
      } catch {
        socketService.answerAgent(req.requestId, undefined, 'failed');
      }
    });
    return () => {
      off();
      socketService.setAgentSource(null);
    };
  }, [hasAgent]);

  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [sessionId, setSessionId] = useState<string>('');
  // Bumped to set the session up again from scratch (a different person signed in): a new session id, a new connection.
  const [sessionEpoch, setSessionEpoch] = useState(0);
  const [currentUser, setCurrentUser] = useState<KerUser | null>(initialUser ?? null);

  // The user's picture (`avatarUrl`): the server fetches it, resizes it and keeps its own copy. A user given at start
  // reaches the server only through the socket (name and email), so the link is sent once the session exists.
  const avatarUrl = currentUser?.avatarUrl;
  useEffect(() => {
    if (sessionId && avatarUrl) ApiService.post('/public/widget/identify', { user: { avatarUrl } }).catch(() => {});
  }, [sessionId, avatarUrl]);

  // The user the server has stored on the contact. The socket handshake only carries the name and email for the live
  // session; the contact itself is written by identify. So the user is sent once the session exists, whether it was there
  // from the start or arrived or changed later (the app loads the signed-in person after the provider mounted, setUser).
  const identifiedKey = useRef('');
  useEffect(() => {
    if (!sessionId || !currentUser) return;
    const key = JSON.stringify(currentUser);
    if (key === identifiedKey.current) return;
    identifiedKey.current = key;
    ApiService.post<{ sessionId?: string }>('/public/widget/identify', { user: currentUser })
      .then((answer) => {
        // A session that belonged to someone else: the server gave this person a new one.
        if (answer?.sessionId && answer.sessionId !== sessionId) void resetSession({ sessionId: answer.sessionId, person: personOf(currentUser) });
        else StorageService.set('session_person', personOf(currentUser)).catch(() => {});
      })
      .catch(() => {});
  }, [sessionId, currentUser]); // eslint-disable-line react-hooks/exhaustive-deps
  const [conversations, setConversations] = useState<KerConversationSummary[]>([]);
  const [conversationsLoaded, setConversationsLoaded] = useState(false);
  const [currentConversation, setCurrentConversation] = useState<KerConversation | null>(null);
  const [messages, setMessages] = useState<KerMessage[]>([]);
  // Live translation (see chat.gateway.ts offerReplyLanguage): the one-time offer, and the language they chose.
  const [langSuggestion, setLangSuggestion] = useState<{ conversationId: number; lang: string; name: string } | null>(null);
  const [replyLang, setReplyLang] = useState<string | null>(null);
  const [isTyping, setIsTyping] = useState(false);
  const [isAiTyping, setIsAiTyping] = useState(false);
  const [chatDraft, setChatDraft] = useState<{ text: string } | null>(null);
  const [chatPrefill, setChatPrefill] = useState<{ text: string } | null>(null);
  const [onlineAgents, setOnlineAgents] = useState(0);
  const [isConnected, setIsConnected] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [hasNotificationPermission, setHasNotificationPermission] = useState(false);
  // One push service per app. Expo unless the app passes its own adapter.
  const notificationAdapter = useMemo(() => notifications?.adapter ?? expoNotificationAdapter(), [notifications?.adapter]);
  const [currentAppVersion, setCurrentAppVersion] = useState(appVersion);
  // Org-configured appearance from /public/widget/init — the dashboard's
  // ChatSettingsTab is the source of truth for orgs that never pass an
  // explicit `theme` prop. themeProp (an explicit developer override) always
  // wins over these when both set the same field.
  const [remoteTheme, setRemoteTheme] = useState<Partial<KerTheme>>({});
  const [remoteChatSettings, setRemoteChatSettings] = useState<Partial<KerChatSettings>>({});
  const [ticketsEnabled, setTicketsEnabled] = useState(false);
  const [callsEnabled, setCallsEnabled] = useState(false);
  const [aiVoiceEnabled, setAiVoiceEnabled] = useState(false);
  const [videoCallsEnabled, setVideoCallsEnabled] = useState(false);
  // The org's settings have arrived; the launcher is not drawn before then, so nobody sees defaults swap for the org's look.
  const [configReady, setConfigReady] = useState(false);

  const theme: KerTheme = { ...DEFAULT_THEME, ...remoteTheme, ...themeProp };
  // ChatScreen's own header previously always showed the hardcoded title
  // "Support" — this dashboard-configured name (same field the web widget's
  // Header.vue shows) had no way to reach it at all. chatSettings (an
  // explicit developer override) still wins when both set `name`.
  const mergedChatSettings: KerChatSettings = { ...remoteChatSettings, ...chatSettings };
  // The tap/link handler below is set up once, so it reads the layout through a ref.
  const singleLayout = useRef(false);
  singleLayout.current = mergedChatSettings.layout === 'single';
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // For the reconnect catch-up below: whether a handshake has completed before, and the current messages.
  const hasConnectedOnce = useRef(false);
  const messagesRef = useRef<KerMessage[]>([]);
  messagesRef.current = messages;
  const pendingTempIds = useRef<Map<string, string>>(new Map());
  const pendingFailTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  // Set while the first message of a new conversation is in flight: resolves
  // with the id the server assigned (read off that message's echo), so any
  // message sent meanwhile lands in the same conversation instead of
  // creating another one.
  const [chatTarget, setChatTarget] = useState<number | null>(null);
  const clearChatTarget = useCallback(() => setChatTarget(null), []);
  const conversationsFresh = useRef(false);
  const draftCreation = useRef<{ tempId: string; promise: Promise<number | null>; resolve: (id: number | null) => void } | null>(null);

  // Open the chat. With openMode 'push' the host app's own navigator shows it: the SDK calls onNavigate and the app
  // does router.push(...) or navigation.navigate(...). It never imports a router, so it works with Expo Router
  // (which no longer allows @react-navigation imports in app code from SDK 56) and with React Navigation alike.
  const navigateTo = useCallback((route: KerNavigationRoute) => {
    if (openMode === 'push' && onNavigate) {
      onNavigate(route);
      return;
    }
    // Default (modal/sheet): open the inline widget
    setIsOpen(true);
    onOpenChat?.();
  }, [openMode, onNavigate, onOpenChat]);

  // Open the chat on the right conversation: from a tapped push notification (its data carries the
  // conversationId, so no URL scheme is involved) or from a <your-scheme>://conversation/:id link.
  useEffect(() => {
    const openFromLink = (conversationId: number) => {
      // Loads the conversation and tells the widget to land on it instead of Home.
      // (The single layout already holds every conversation in its one continuous chat.)
      if (!singleLayout.current) void openConversation(conversationId);
      setChatTarget(conversationId);
      navigateTo({ type: 'conversation', conversationId });
    };

    KerAbieDeepLinkService.init({ onConversation: openFromLink });

    let live = true;
    let stopListening: (() => void) | undefined;
    Promise.resolve(notificationAdapter.onTap((data) => {
      const id = Number(data.conversationId);
      if (Number.isInteger(id) && id > 0) openFromLink(id);
    })).then((stop) => { if (live) stopListening = stop; else stop(); });

    return () => {
      live = false;
      stopListening?.();
      KerAbieDeepLinkService.destroy();
    };
  }, [navigateTo]); // eslint-disable-line react-hooks/exhaustive-deps

  // Applies the org's dashboard settings. Runs first from the copy remembered from the last launch (so the launcher
  // shows the org's own look immediately), then again with the fresh answer from /public/widget/init.
  const applySettings = (s: any) => {
    setRemoteTheme({
      ...(s.primaryColor ? { primaryColor: s.primaryColor } : {}),
      // No end color saved but a brand color is: a gradient made from the brand color alone.
      ...(s.secondaryColor ? { secondaryColor: s.secondaryColor } : s.primaryColor ? { secondaryColor: tonalEnd(s.primaryColor) } : {}),
      ...(s.colorType ? { colorType: s.colorType } : {}),
      ...(s.borderRadius ? { borderRadius: s.borderRadius } : {}),
      ...(s.theme ? { mode: s.theme } : {}),
      ...(s.chatbotAvatarUrl ? { chatbotAvatarUrl: s.chatbotAvatarUrl } : {}),
      // Custom launcher icon (already plan-gated server-side) and its size.
      ...(s.launcherIconUrl ? { bubbleIcon: { uri: s.launcherIconUrl } } : {}),
      ...(s.launcherIconSize ? { bubbleIconSize: s.launcherIconSize } : {}),
    });
    // Same dashboard-configured values the web widget reads, so one
    // save in ChatSettingsTab reaches RN apps without the integrator
    // hardcoding them via the chatSettings prop (which still wins).
    setRemoteChatSettings({
      ...(s.name ? { name: s.name } : {}),
      ...(s.welcomeMessage ? { welcomeMessage: s.welcomeMessage } : {}),
      ...(s.offlineMessage ? { offlineMessage: s.offlineMessage } : {}),
      ...(typeof s.showBranding === 'boolean' ? { showBranding: s.showBranding } : {}),
      ...(typeof s.typingIndicator === 'boolean' ? { typingIndicator: s.typingIndicator } : {}),
      ...(typeof s.chatbotEnabled === 'boolean' ? { chatbotEnabled: s.chatbotEnabled } : {}),
      ...(s.layout ? { layout: s.layout } : {}),
      ...(typeof s.chatHistoryEnabled === 'boolean' ? { chatHistoryEnabled: s.chatHistoryEnabled } : {}),
      logoUrl: s.logoUrl ?? null,
      ...(typeof s.showNavigation === 'boolean' ? { showNavigation: s.showNavigation } : {}),
      ...(typeof s.showGreeting === 'boolean' ? { showGreeting: s.showGreeting } : {}),
      greetingText: s.greetingText ?? null,
      ...(typeof s.showStatusChip === 'boolean' ? { showStatusChip: s.showStatusChip } : {}),
      statusChipText: s.statusChipText ?? null,
      ...(typeof s.showMenu === 'boolean' ? { showMenu: s.showMenu } : {}),
      ...(s.launcherType ? { launcherType: s.launcherType } : {}),
      ...(s.searchbarPlaceholder ? { searchbarPlaceholder: s.searchbarPlaceholder } : {}),
      ...(typeof s.customerEnrichmentEnabled === 'boolean' ? { customerEnrichmentEnabled: s.customerEnrichmentEnabled } : {}),
      ...(s.customerEnrichmentForm ? { customerEnrichmentForm: s.customerEnrichmentForm } : {}),
      guidedGreeting: s.guidedGreeting ?? null,
    });
    if (typeof s.ticketsEnabled === 'boolean') setTicketsEnabled(s.ticketsEnabled);
    if (typeof s.callsEnabled === 'boolean') setCallsEnabled(s.callsEnabled);
    if (typeof s.aiVoiceEnabled === 'boolean') setAiVoiceEnabled(s.aiVoiceEnabled);
    if (typeof s.videoCallsEnabled === 'boolean') setVideoCallsEnabled(s.videoCallsEnabled);
    setConfigReady(true);
  };

  // Init session
  useEffect(() => {
    (async () => {
      let sid = await StorageService.get<string>('session_id');
      const person = personOf(currentUser);

      // A session belongs to one person. One kept for a signed-in person is not used by anyone else, nor by nobody after
      // them (the app was closed between a sign-out and the next sign-in): it is dropped, with its notifications.
      const savedPerson = await StorageService.get<string>('session_person');
      if (sid && sessionIsOthers(savedPerson, person)) {
        ApiService.init({ widgetKey, sessionId: sid });
        await ApiService.delete('/public/widget/push-token').catch(() => {});
        await StorageService.remove('cache:conversations:' + widgetKey).catch(() => {});
        sid = null;
      }
      if (!sid) {
        sid = generateSessionId();
        await StorageService.set('session_id', sid);
      }

      try {
        const cached = await StorageService.get<any>('widget_settings:' + widgetKey);
        if (cached) applySettings(cached);
      } catch {}

      ApiService.init({ widgetKey, sessionId: sid });

      // The server decides whose the session is: it answers with the session this person must use, a new one when the one
      // sent belongs to someone else. This comes before anything is loaded, so another person's chats are never fetched.
      if (currentUser) {
        const answer = await ApiService.post<{ sessionId?: string }>('/public/widget/identify', { user: currentUser }).catch(() => null);
        identifiedKey.current = JSON.stringify(currentUser);
        if (answer?.sessionId && answer.sessionId !== sid) {
          await ApiService.delete('/public/widget/push-token').catch(() => {});
          await StorageService.remove('cache:conversations:' + widgetKey).catch(() => {});
          sid = answer.sessionId;
          await StorageService.set('session_id', sid);
          ApiService.init({ widgetKey, sessionId: sid });
        }
      }
      await StorageService.set('session_person', person);
      // The phone's notification token, if the app gave one in this run, belongs to the session now in use.
      NotificationService.registerLast();
      setSessionId(sid);

      // Restore this visitor's chat history — visitor:ready (the socket
      // handshake) only returns ids, never messages. Empty for a visitor who
      // hasn't sent anything yet (no conversation exists until they do).
      // Retried: this runs on every fresh mount, including the one Android does when it has killed the app in the
      // background and recreates it on reopen — exactly when the device's own network reacquisition can still be
      // racing this request. One failed attempt here used to mean an empty "conversation gone" screen with nothing
      // to retry it; a couple of short retries covers the time the connection usually takes to settle.
      try {
        let history: { conversationId: number | null; messages: any[] } | null = null;
        for (let attempt = 0; attempt < 3 && !history; attempt++) {
          if (attempt > 0) await new Promise((r) => setTimeout(r, 1000 * attempt));
          try {
            history = await ApiService.get<{ conversationId: number | null; messages: any[] }>('/public/widget/messages');
          } catch {
            if (attempt === 2) throw new Error('history fetch failed');
          }
        }
        if (history?.messages?.length) setMessages(history.messages.map(mapIncomingMessage));
      } catch {}

      // The conversation list: remembered copy first, then the server's answer. A failed request keeps what is shown.
      StorageService.get<KerConversationSummary[]>('cache:conversations:' + widgetKey)
        .then((remembered) => { if (remembered && !conversationsFresh.current) { setConversations(remembered); setConversationsLoaded(true); } })
        .catch(() => {});
      refreshConversations();

      // Resolve orgId from widget key before connecting socket
      let orgId = 0;
      try {
        const data = await ApiService.get<{ orgId?: number; settings?: any }>('/public/widget/init');
        orgId = data.orgId ?? 0;

        const s = data.settings ?? {};
        StorageService.set('widget_settings:' + widgetKey, s).catch(() => {});
        applySettings(s);

        // One continuous chat (single layout): the whole recent history, not just the latest conversation.
        // Same retry reasoning as the fetch above — this one just as easily races the device's network coming back.
        if (s.layout === 'single' && s.chatHistoryEnabled !== false) {
          (async () => {
            for (let attempt = 0; attempt < 3; attempt++) {
              if (attempt > 0) await new Promise((r) => setTimeout(r, 1000 * attempt));
              try {
                const all = await ApiService.get<{ messages: any[] }>('/public/widget/messages', { all: '1' });
                if (all.messages?.length) setMessages(all.messages.map(mapIncomingMessage));
                return;
              } catch {}
            }
          })();
        }
      } catch {}

      socketService.connect({
        widgetKey,
        sessionId: sid,
        orgId,
        appName,
        appVersion: currentAppVersion,
        appBuild,
        user: currentUser ?? undefined,
      });
    })();

    return () => { socketService.disconnect(); };
  }, [widgetKey, sessionEpoch]); // eslint-disable-line react-hooks/exhaustive-deps

  // Socket events
  useEffect(() => {
    const unsubs = [
      socketService.on('connect', () => setIsConnected(true)),
      socketService.on('disconnect', () => {
        // A reply in flight is lost with the connection; don't leave the typing/thinking indicator up.
        if (typingTimer.current) { clearTimeout(typingTimer.current); typingTimer.current = null; }
        setIsTyping(false);
        setIsAiTyping(false);
        setIsConnected(false);
      }),
      socketService.on('visitor_ready', (data: { conversationId: number | null; agentsOnline?: boolean }) => {
        // Only a boolean here (agents:online later carries the real count) —
        // already reflects the dashboard's manual online/offline override.
        if (typeof data.agentsOnline === 'boolean') {
          setOnlineAgents((n) => (data.agentsOnline ? Math.max(n, 1) : 0));
        }
        const convId = data.conversationId;
        if (convId) setCurrentConversation((prev) => prev ?? newConversationState(convId));

        // Socket.io doesn't replay anything sent while we were disconnected, so after a reconnect pull
        // the history again and merge in the replies we missed (the visitor's own messages are skipped:
        // a send still awaiting its ack has a temp id here and would be added a second time).
        if (!hasConnectedOnce.current) { hasConnectedOnce.current = true; return; }
        refreshConversations();
        ApiService.get<{ messages: any[] }>('/public/widget/messages')
          .then((history) => {
            const known = new Set(messagesRef.current.map((m) => m.id));
            const fresh = (history.messages ?? []).map(mapIncomingMessage).filter((m) => m.senderType !== 'visitor' && !known.has(m.id));
            if (!fresh.length) return;
            // Appending at the end put replies that arrived while disconnected after messages the visitor sent on
            // reconnecting, even when the missed reply is chronologically earlier — sorting by createdAt keeps the
            // list in the order it was actually sent, the way it reads on reopening after the app was minimized.
            setMessages((prev) => [...prev, ...fresh.filter((m) => !prev.some((p) => p.id === m.id))]
              .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()));
            if (!isOpen) setUnreadCount((n) => n + fresh.length);
          })
          .catch(() => {});
      }),
      socketService.on<KerMessage & { streamId?: string }>('message', (raw) => {
        const msg = mapIncomingMessage(raw);
        // Echo of a new conversation's first message — the earliest point its
        // server-assigned id is known.
        const draft = draftCreation.current;
        if (draft && raw.conversationId && msg.senderType === 'visitor' && pendingTempIds.current.get(draft.tempId) === msg.body) {
          draftCreation.current = null;
          draft.resolve(raw.conversationId);
          setCurrentConversation((prev) => prev ?? newConversationState(raw.conversationId!));
        }
        setMessages((prev) => {
          // A streamed AI reply — swap the streaming placeholder (see
          // 'message_start'/'message_chunk' below) for the persisted final
          // message, matched by streamId rather than the body-match used
          // for this client's own optimistic sends below (a bot reply was
          // never something this client sent, so it can't be in pendingTempIds).
          if ((raw as any).streamId) {
            const placeholderId = `stream_${(raw as any).streamId}`;
            if (prev.some((m) => m.id === placeholderId)) {
              return prev.map((m) => m.id === placeholderId ? msg : m);
            }
          }

          // Replace a pending optimistic message that matches this incoming echo. Matching by body text alone would
          // also catch an agent's or bot's reply that happens to say the same thing ("ok", "yes", a quick-reply
          // label) — the visitor's own sent bubble would be overwritten with someone else's message and go missing,
          // only to reappear out of order once its real echo arrived with nothing left to match. senderType must be
          // the visitor's own for this to be a genuine echo of something this client sent.
          const pendingMatch = msg.senderType === 'visitor'
            ? [...pendingTempIds.current.entries()].find(([, body]) => body === msg.body)
            : undefined;
          if (pendingMatch) {
            const [tid] = pendingMatch;
            pendingTempIds.current.delete(tid);
            const timer = pendingFailTimers.current.get(tid);
            if (timer !== undefined) {
              clearTimeout(timer);
              pendingFailTimers.current.delete(tid);
            }
            return prev.map((m) => m.id === tid ? { ...msg, status: 'sent' as const } : m);
          }
          if (prev.some((m) => m.id === msg.id)) return prev;
          return [...prev, msg];
        });
        if (!isOpen) setUnreadCount((n) => n + 1);
      }),
      // AI reply streaming start — pushes a placeholder bubble immediately
      // (chat.gateway.ts runChatbot emits this on the first token), replaced
      // in place by 'message' above once the full reply is persisted.
      socketService.on<{ conversationId: number; streamId: string; senderName?: string }>('message_start', (data) => {
        setMessages((prev) => {
          const id = `stream_${data.streamId}`;
          if (prev.some((m) => m.id === id)) return prev;
          return [...prev, {
            id,
            body: '',
            createdAt: new Date().toISOString(),
            senderType: 'bot',
            senderName: data.senderName ?? 'AI Assistant',
            streaming: true,
          }];
        });
      }),
      socketService.on<{ streamId: string; delta: string }>('message_chunk', (data) => {
        setMessages((prev) => {
          const id = `stream_${data.streamId}`;
          return prev.map((m) => m.id === id ? { ...m, body: m.body + data.delta } : m);
        });
      }),
      socketService.on('typing', (data: { typing?: boolean; userId?: number }) => {
        if (typingTimer.current) { clearTimeout(typingTimer.current); typingTimer.current = null; }
        // userId 0 is the chatbot's typing identity (chat.gateway.ts runChatbot).
        setIsAiTyping(data.userId === 0 && data.typing !== false);
        if (data.typing === false) {
          setIsTyping(false);
          return;
        }
        setIsTyping(true);
        // Safety net in case a corresponding typing:false never arrives
        // (e.g. the sender's connection drops mid-"typing").
        // The chatbot emits one typing:true and then streams, so it gets a longer net than a human agent.
        typingTimer.current = setTimeout(() => { setIsTyping(false); setIsAiTyping(false); }, data.userId === 0 ? 30000 : 3000);
      }),
      socketService.on('online_agents', (data: any) => {
        setOnlineAgents(data.count ?? 0);
      }),
      // The server rejected a send: fail the oldest message still waiting for its echo right away, instead of
      // after the 8s timer. The reason goes to the console for the app's developer, not to the visitor.
      socketService.on('send_error', (err: { message?: string } | string | undefined) => {
        const first = pendingTempIds.current.keys().next();
        if (first.done) return;
        const tid = first.value;
        console.warn('[KerAbie] Message not sent:', typeof err === 'string' ? err : err?.message);
        // Handled here, so no global handler sees it: send the real server reason to us as well.
        reportError({ type: 'handled', message: `Message not sent: ${typeof err === 'string' ? err : err?.message ?? 'unknown'}` });
        pendingTempIds.current.delete(tid);
        const timer = pendingFailTimers.current.get(tid);
        if (timer !== undefined) {
          clearTimeout(timer);
          pendingFailTimers.current.delete(tid);
        }
        if (draftCreation.current?.tempId === tid) {
          draftCreation.current.resolve(null);
          draftCreation.current = null;
        }
        setMessages((prev) => prev.map((m) => m.id === tid ? { ...m, status: 'failed' as const } : m));
      }),
      // Backend emits 'chat:message:linkpreview' (chat.gateway.ts /
      // link-preview.queue.ts) — this was listening for a name ('link_preview')
      // the server never sends, so a link's preview never reached the
      // visitor's own chat window once fetched.
      socketService.on<{ conversationId: number; lang: string; name: string }>('lang_suggest', (d) => setLangSuggestion(d)),
      socketService.on<{ conversationId: number; replyLang?: string | null }>('translation', (d) => {
        if (d.replyLang !== undefined) setReplyLang(d.replyLang);
      }),
      socketService.on<{ messageId: number; linkPreview: KerLinkPreview }>('chat:message:linkpreview', (data) => {
        setMessages((prev) =>
          prev.map((m) => (m.id === data.messageId ? { ...m, linkPreview: data.linkPreview } : m)),
        );
      }),
    ];
    return () => { unsubs.forEach((u) => u()); };
  }, [isOpen]);

  useEffect(() => { installGlobalErrorHandlers(); }, []);

  // The app's screen (the `screen` prop) goes to the server so agents see where the visitor is.
  useEffect(() => {
    if (screen) socketService.setScreen(screen);
  }, [screen]);

  // Reset unread when opened
  useEffect(() => {
    if (isOpen) setUnreadCount(0);
  }, [isOpen]);

  const refreshConversations = useCallback(async () => {
    try {
      const res = await ApiService.get<{ conversations?: KerConversationSummary[] }>('/public/widget/conversations');
      const list = res.conversations ?? [];
      conversationsFresh.current = true;
      setConversations(list);
      StorageService.set('cache:conversations:' + widgetKey, list).catch(() => {});
    } catch {
      // keep the remembered list on error
    } finally {
      setConversationsLoaded(true);
    }
  }, [widgetKey]);

  const markConversationRead = useCallback((id: number) => {
    // Fire and forget: the badge is a nicety and must never get in the way of reading.
    ApiService.post(`/public/widget/conversations/${id}/read`, {}).catch(() => {});
    setConversations((prev) => prev.map((c) => (c.id === id && c.unreadCount > 0 ? { ...c, unreadCount: 0 } : c)));
  }, []);

  const startNewConversation = useCallback(() => {
    draftCreation.current = null;
    setCurrentConversation(null);
    setMessages([]);
    setIsTyping(false);
    setIsAiTyping(false);
  }, []);

  const openConversation = useCallback(async (id: number) => {
    draftCreation.current = null;
    setCurrentConversation((prev) => (prev?.id === id ? prev : newConversationState(id)));
    setIsTyping(false);
    setIsAiTyping(false);
    try {
      const history = await ApiService.get<{ messages: any[] }>('/public/widget/messages', { conversationId: String(id) });
      setMessages((history.messages ?? []).map(mapIncomingMessage));
    } catch {
      // keep what is on screen; the list row stays tappable to retry
    }
  }, []);

  const open = useCallback(() => {
    setIsOpen(true);
    onOpenChat?.();
  }, [onOpenChat]);

  const close = useCallback(() => {
    setIsOpen(false);
    onCloseChat?.();
  }, [onCloseChat]);

  const toggle = useCallback(() => {
    setIsOpen((v) => !v);
  }, []);

  const campaigns = useCampaignTriggers({
    widgetKey,
    screen,
    hasChatted: messages.length > 0 || conversations.length > 0 || currentConversation !== null,
    chatOpen: isOpen,
  });
  const noteCampaignReply = campaigns.noteReply;

  const sendMessage = useCallback(
    async (body: string, attachments?: KerAttachment[], choice?: { flowId: string; choiceId: string }) => {
      noteCampaignReply();
      let convId = currentConversation?.id ?? null;
      if (!convId && draftCreation.current) convId = await draftCreation.current.promise;
      const tempId = `opt_${Date.now()}`;
      const firstAttachment = attachments?.[0];
      const optimistic: KerMessage = {
        id: tempId,
        body,
        createdAt: new Date().toISOString(),
        senderType: 'visitor',
        status: 'pending',
        attachments,
        // Mirrors the real wire format (type + metadata) so MessageBubble has
        // one rendering path for both this optimistic bubble and the real
        // echo that replaces it — metadata.url here is firstAttachment.url,
        // the local-only preview (see KerAttachment), not a fetchable server URL.
        type: firstAttachment?.type as KerMessage['type'],
        metadata: firstAttachment ? { url: firstAttachment.url, fileName: firstAttachment.name } : undefined,
      };
      setMessages((prev) => [...prev, optimistic]);

      if (!socketService.isConnected) {
        setMessages((prev) =>
          prev.map((m) => m.id === tempId ? { ...m, status: 'failed' as const } : m),
        );
        return;
      }

      pendingTempIds.current.set(tempId, body);
      if (!convId) {
        let resolve!: (id: number | null) => void;
        const promise = new Promise<number | null>((r) => { resolve = r; });
        draftCreation.current = { tempId, promise, resolve };
      }
      socketService.sendMessage(convId ?? undefined, body, attachments, choice);

      // Mark failed if no echo from server within 8s
      const timer = setTimeout(() => {
        if (draftCreation.current?.tempId === tempId) {
          draftCreation.current.resolve(null);
          draftCreation.current = null;
        }
        if (pendingTempIds.current.has(tempId)) {
          pendingTempIds.current.delete(tempId);
          pendingFailTimers.current.delete(tempId);
          setMessages((prev) =>
            prev.map((m) => m.id === tempId ? { ...m, status: 'failed' as const } : m),
          );
        }
      }, 8000);
      pendingFailTimers.current.set(tempId, timer);
    },
    [currentConversation, noteCampaignReply],
  );

  const refreshGreeting = useCallback(async () => {
    try {
      const r = await ApiService.get<{ guidedGreeting?: KerGuidedGreeting | null }>('/public/widget/greeting');
      setRemoteChatSettings((prev) => ({ ...prev, guidedGreeting: r.guidedGreeting ?? null }));
    } catch {}
  }, []);

  // The offer and the chosen language belong to one conversation: starting or switching to another begins afresh.
  const activeConversationId = currentConversation?.id ?? null;
  useEffect(() => { setLangSuggestion(null); setReplyLang(null); }, [activeConversationId]);

  const answerLangOffer = useCallback(async (accept: boolean) => {
    if (!langSuggestion) return;
    try {
      await socketService.setReplyLang(langSuggestion.conversationId, accept ? langSuggestion.lang : null);
      if (accept) setReplyLang(langSuggestion.lang);
      else setLangSuggestion(null);
    } catch { /* the offer stays so they can tap again */ }
  }, [langSuggestion]);

  const setReplyLanguage = useCallback(async (on: boolean) => {
    const conversationId = langSuggestion?.conversationId ?? currentConversation?.id;
    if (!conversationId) return;
    const next = on ? langSuggestion?.lang ?? null : null;
    if (on && !next) return;
    try {
      await socketService.setReplyLang(conversationId, next);
      setReplyLang(next);
    } catch { /* unchanged */ }
  }, [langSuggestion, currentConversation?.id]);

  const translateMessage = useCallback(async (msg: KerMessage): Promise<string | null> => {
    const conversationId = currentConversation?.id;
    const to = langSuggestion?.lang;
    if (!conversationId || !to) return null;
    try { return await socketService.translateMessage(conversationId, msg.id, to); } catch { return null; }
  }, [currentConversation?.id, langSuggestion?.lang]);

  const retryMessage = useCallback(
    async (msg: KerMessage) => {
      if (msg.status !== 'failed') return;
      setMessages((prev) => prev.filter((m) => m.id !== msg.id));
      await sendMessage(msg.body, msg.attachments);
    },
    [sendMessage],
  );

  const setUser = useCallback(
    (user: KerUser) => {
      setCurrentUser(user);
      StorageService.set('user', user);
    },
    [],
  );

  const clearUser = useCallback(() => {
    setCurrentUser(null);
    StorageService.remove('user');
    setMessages([]);
    setCurrentConversation(null);
  }, []);

  const updateAttribute = useCallback(
    (key: string, value: string) => {
      const attrs = currentUser?.customAttributes ?? {};
      const updated = { ...currentUser, customAttributes: { ...attrs, [key]: value } };
      setCurrentUser(updated as KerUser);
    },
    [currentUser],
  );

  // A session belongs to one person. When someone else signs in (or nobody does) after a signed-in person, nothing of the
  // earlier one may carry over: the session id, the conversations and the connection are all started again, and the earlier
  // session stops pushing notifications to this phone. `next` is a session the server has given the new person.
  const resetSession = useCallback(async (next?: { sessionId: string; person: string }) => {
    await ApiService.delete('/public/widget/push-token').catch(() => {});
    setSessionId(''); // until the new one exists, nothing is sent for the new person on the old session
    identifiedKey.current = '';
    setMessages([]);
    setConversations([]);
    setConversationsLoaded(false);
    setCurrentConversation(null);
    setChatTarget(null);
    setChatDraft(null);
    setChatPrefill(null);
    setUnreadCount(0);
    await Promise.all([
      next ? StorageService.set('session_id', next.sessionId) : StorageService.remove('session_id'),
      next ? StorageService.set('session_person', next.person) : StorageService.remove('session_person'),
      StorageService.remove('cache:conversations:' + widgetKey),
    ]).catch(() => {});
    setSessionEpoch((n) => n + 1);
  }, [widgetKey]);

  // Call when the person signs out of the app. Their chats stay with them: the session is dropped, its notifications stop,
  // and the next person, or an anonymous visitor, starts a new one.
  const logout = useCallback(async () => {
    appliedUserKey.current = '';
    appliedPerson.current = '';
    clearUser();
    await resetSession();
  }, [clearUser, resetSession]);

  // The `user` prop is followed after mount: signing in gives the person's name to the team, signing out forgets it.
  const userKey = initialUser ? JSON.stringify(initialUser) : '';
  const appliedUserKey = useRef(userKey);
  const appliedPerson = useRef(personOf(initialUser));
  useEffect(() => {
    if (userKey === appliedUserKey.current) return;
    appliedUserKey.current = userKey;
    const before = appliedPerson.current;
    const after = personOf(initialUser);
    appliedPerson.current = after;
    // Anonymous to signed in keeps the session (the chat so far is theirs); signed in to anyone else starts over.
    if (sessionIsOthers(before, after)) void resetSession();
    if (initialUser) setUser(initialUser);
    else clearUser();
  }, [userKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const requestNotificationPermission = useCallback(async () => {
    const granted = await notificationAdapter.requestPermission();
    setHasNotificationPermission(granted);
    if (granted) {
      const registration = await notificationAdapter.getToken();
      if (registration) {
        NotificationService.registerToken(registration.token, registration.provider);
        notifications?.onTokenRegister?.(registration.token, registration.provider);
      }
    }
    return granted;
  }, [notificationAdapter, notifications]);

  const registerNotificationToken = useCallback((token: string, provider: KerPushProvider = 'expo') => {
    NotificationService.registerToken(token, provider);
    notifications?.onTokenRegister?.(token, provider);
  }, [notifications]);

  /**
   * Open the chat widget with contextual data pre-loaded.
   * The context is sent to the backend so the agent sees it immediately.
   *
   * Use cases: product click, order inquiry, failed transaction, ride issue, etc.
   */
  // Search-bar launcher: ChatScreen sends the text (and any staged attachment) on mount.
  const openWithDraft = useCallback((draft: { text: string }) => {
    setChatDraft({ text: draft.text });
    setIsOpen(true);
  }, []);
  const clearChatDraft = useCallback(() => setChatDraft(null), []);
  const clearChatPrefill = useCallback(() => setChatPrefill(null), []);

  const openWithContext = useCallback((context: KerChatContext) => {
    // Fire-and-forget: send context to backend (needs the session; the chat still opens without it)
    if (sessionId) {
      ApiService.post('/public/widget/context', {
        contextType: context.type,
        contextId: context.id ?? null,
        contextTitle: context.title ?? null,
        contextData: context.data ?? null,
      }).catch(() => {});
    }

    if (context.openChat !== false) {
      // Straight into a new chat (the single layout has just the one) with what it is about in the message box.
      if (mergedChatSettings.layout !== 'single') startNewConversation();
      setChatPrefill({ text: contextMessage(context) });
      setIsOpen(true);
      onOpenChat?.();
    }
  }, [sessionId, onOpenChat, mergedChatSettings.layout, startNewConversation]);

  const ctx: KerAbieContextValue = {
    isOpen,
    open,
    close,
    toggle,
    unreadCount,
    conversations,
    conversationsLoaded,
    chatTarget,
    clearChatTarget,
    startNewConversation,
    openConversation,
    refreshConversations,
    markConversationRead,
    currentConversation,
    messages,
    sendMessage,
    refreshGreeting,
    retryMessage,
    langSuggestion,
    replyLang,
    answerLangOffer,
    setReplyLanguage,
    translateMessage,
    isTyping,
    isAiTyping,
    onlineAgents,
    isConnected,
    currentUser,
    setUser,
    logout,
    updateAttribute,
    appName,
    appVersion: currentAppVersion,
    appBuild,
    setAppVersion: setCurrentAppVersion,
    hasNotificationPermission,
    requestNotificationPermission,
    registerNotificationToken,
    visitorName: currentUser?.name ?? '',
    chatDraft,
    openWithDraft,
    clearChatDraft,
    chatPrefill,
    clearChatPrefill,
    openWithContext,
    callAction,
    agentElement: agentUi.element,
    config: {
      widgetKey,
      openMode,
      position,
      offset,
      hideFloatingButton,
      theme,
      ticketsEnabled,
      callsEnabled,
      aiVoiceEnabled,
      videoCallsEnabled,
      customerEnrichmentEnabled: mergedChatSettings.customerEnrichmentEnabled === true,
      customerEnrichmentForm: mergedChatSettings.customerEnrichmentForm ?? null,
      configReady,
      launcherType: mergedChatSettings.launcherType ?? 'bubble',
      searchbarPlaceholder: mergedChatSettings.searchbarPlaceholder ?? 'Ask anything...',
    },
  };

  return (
    <KerAbieContext.Provider value={ctx}>
      {children}
      {/* The screens the AI shows (a list to tap, a confirmation, an address box) are drawn by the chat window while it is open,
          and here when it is not, so they also show during live voice. Never both: two sheets cannot be on screen together. */}
      {!(isOpen && (openMode === 'modal' || !hideFloatingButton)) && <SdkErrorBoundary>{agentUi.element}</SdkErrorBoundary>}
      {campaigns.campaign && (
        <SdkErrorBoundary><CampaignBanner
          campaign={campaigns.campaign}
          theme={theme}
          name={mergedChatSettings.name ?? appName ?? ''}
          position={position}
          offset={offset}
          onDismiss={campaigns.dismiss}
          onOpen={() => { campaigns.engage(false); open(); }}
          onCta={() => {
            const c = campaigns.campaign!;
            campaigns.engage(true);
            if (c.ctaAction === 'open_link') {
              // The API only accepts http(s) links; check again so a bad value can never launch another scheme.
              if (c.ctaUrl && /^https?:\/\//i.test(c.ctaUrl)) Linking.openURL(c.ctaUrl).catch(() => {});
            } else if (c.ctaAction === 'open_kb' && onOpenKnowledgeBase) {
              onOpenKnowledgeBase();
            } else {
              open();
            }
          }}
        /></SdkErrorBoundary>
      )}
      {openMode === 'modal' && (
        <Modal
          visible={isOpen}
          animationType="slide"
          presentationStyle="pageSheet"
          onRequestClose={close}
        >
          <SdkErrorBoundary><WidgetShell onClose={close} theme={theme} chatSettings={mergedChatSettings} /></SdkErrorBoundary>
        </Modal>
      )}
      {openMode !== 'modal' && !hideFloatingButton && isOpen && (
        <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, top: 0, pointerEvents: 'box-none' }}>
          <SdkErrorBoundary><WidgetShell onClose={close} theme={theme} chatSettings={mergedChatSettings} /></SdkErrorBoundary>
        </View>
      )}
    </KerAbieContext.Provider>
  );
}
