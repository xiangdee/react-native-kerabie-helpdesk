import type { KerAbieAgentConfig } from '../agent/types';
import { ImageSourcePropType } from 'react-native';

export interface KerKbArticle {
  id: number;
  title: string;
  content: string;
  type: string;
  category: string;
  imageUrl?: string | null;
  views: number;
  updatedAt: string;
}

export interface KerStoreProduct {
  id: number;
  name: string;
  description?: string | null;
  price: number;
  currency: string;
  imageUrl?: string | null;
  category?: string | null;
  stock?: number | null;
}

export interface KerUser {
  id?: string;
  name?: string;
  email?: string;
  phone?: string;
  role?: string;
  /** A link (https) to the user's picture, shown to your team. We keep our own resized copy; the link itself is never shown. */
  avatarUrl?: string;
  customAttributes?: Record<string, string>;
}

export interface KerTheme {
  primaryColor?: string;
  /** Gradient end color — only applied when colorType is 'gradient'. Mirrors the web dashboard's ChatWidget.secondaryColor. */
  secondaryColor?: string;
  colorType?: 'gradient' | 'singleColor';
  borderRadius?: 'none' | 'small' | 'medium' | 'large';
  /** Light/dark palette — mirrors the dashboard's ChatWidget.theme; 'auto' follows the device's color scheme. */
  mode?: 'light' | 'dark' | 'auto';
  /** Overrides the palette's background — leave unset to follow `mode`. */
  backgroundColor?: string;
  textColor?: string;
  bubbleColor?: string;
  bubbleIcon?: ImageSourcePropType;
  bubbleSize?: number;
  /** Size of the icon inside the floating button — mirrors the dashboard's ChatWidget.launcherIconSize (16–48). */
  bubbleIconSize?: number;
  fontFamily?: string;
  agentBubbleColor?: string;
  userBubbleColor?: string;
  /** Custom mascot/icon shown next to AI replies (ChatWidget.chatbotAvatarUrl) — MessageBubble falls back to a generic 🤖 when unset. */
  chatbotAvatarUrl?: string;
}

export interface KerNotification {
  id: string;
  type: 'new_message' | 'conversation_assigned' | 'system';
  title: string;
  body: string;
  conversationId?: number;
  timestamp: string;
}

/** One button of a guided flow (a menu the organisation built in the dashboard). */
export interface KerGuidedChoice { id: string; label: string }

/** The opening question of the organisation's guided flow, with its buttons, shown before the visitor types. */
export interface KerGuidedGreeting { flowId: string; message: string; choices: KerGuidedChoice[] }

export interface KerMessage {
  id: number | string;
  /** Set on messages from the server; absent on local optimistic bubbles. */
  conversationId?: number;
  body: string;
  createdAt: string;
  senderType: 'visitor' | 'agent' | 'bot';
  senderName?: string;
  senderAvatar?: string;
  /** Local-only, pre-send scaffolding for ctx.sendMessage(body, attachments) —
   *  the actual wire format (and what MessageBubble renders) is `type` +
   *  `metadata`, matching the server's message shape 1:1 (see chat-cache.service.ts
   *  CachedMessage). sendMessage() derives `type`/`metadata` from the first
   *  entry here for its own optimistic bubble, same as the chat widget does. */
  attachments?: KerAttachment[];
  type?: 'text' | 'image' | 'file' | 'audio' | 'video' | 'system';
  /** `articles` is the KB citation(s) an AI reply matched (chatbot.service.ts buildContext). */
  metadata?: { url?: string; fileName?: string; mimeType?: string; articles?: Array<{ id: number; title: string }>; [key: string]: any };
  status?: 'pending' | 'sent' | 'delivered' | 'read' | 'failed';
  /** Set async, after the message arrives, via the 'chat:message:linkpreview' socket event. */
  linkPreview?: KerLinkPreview;
  /** True while an AI reply is still streaming in (chat:message:start..chat:message:chunk) — MessageBubble shows a blinking cursor instead of the sent/read ticks. */
  streaming?: boolean;
}

export interface KerAttachment {
  id: string;
  /** For local optimistic display only (a local file:// URI or similar) —
   *  attachments are private objects; the real, fetchable URL only exists
   *  server-side, resolved fresh per read from `key` (see chat.service.ts
   *  resolveAttachmentUrls). Never assume this is fetchable once the
   *  message has round-tripped through the server. */
  url: string;
  /** S3 object key — what actually gets sent to the server so it can
   *  resolve a signed URL. Absent for a purely local/optimistic attachment
   *  that hasn't finished uploading yet. */
  key?: string;
  type: 'image' | 'file' | 'audio' | 'video';
  name?: string;
  size?: number;
}

export interface KerLinkPreview {
  url: string;
  title: string;
  description?: string;
  image?: string;
  favicon?: string;
  siteName?: string;
}

export interface KerConversation {
  id: number;
  status: 'open' | 'resolved' | 'closed';
  assignedAgent?: { id: number; name: string; avatar?: string };
  lastMessage?: KerMessage;
  unreadCount: number;
  createdAt: string;
  updatedAt: string;
}

/** One row of the visitor's conversation list (the Chat tab), as the server summarises it. */
export interface KerConversationSummary {
  id: number;
  name: string;
  avatar?: string | null;
  lastMessage: string;
  lastMessageTime: string;
  unreadCount: number;
  isOnline?: boolean;
}

export type KerTicketPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
export type KerTicketStatus = 'WAITING' | 'ACTIVE' | 'RESOLVED' | 'CLOSED';

export interface KerTicket {
  id: number;
  subject?: string | null;
  status: KerTicketStatus;
  priority: KerTicketPriority;
  slaDueAt?: string | null;
  createdAt: string;
}

export interface KerTicketMessage {
  id: number | string;
  body: string;
  senderRole: 'agent' | 'customer';
  senderName?: string;
  createdAt: string;
}

export type OpenMode = 'modal' | 'sheet' | 'push';
export type BubblePosition = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';

/**
 * Nudges the launcher (and the campaign banner/search bar that stack off it) off its corner —
 * e.g. to clear a host app's bottom tab bar. Points, additive to the position's base inset;
 * positive always means "further from the near edge" on both axes, regardless of which corner
 * is active. Mirrors the web widget's window.Kerabie.setOffset()/KERConfig.offset.
 */
export interface KerBubbleOffset {
  x?: number;
  y?: number;
}

export interface KerNavigationRoute {
  /** The screen to navigate to */
  type: 'conversation' | 'inbox';
  /** Present when type === 'conversation' */
  conversationId?: number;
}

/** The push service a token came from. These are the values the Kerabie API accepts. */
export type KerPushProvider = 'expo' | 'fcm';

/**
 * The one push service your app uses. Kerabie keeps a single token per visitor session, so pass one adapter.
 * Expo is built in (`expoNotificationAdapter`); for Firebase or anything else, supply an object with these three methods.
 */
export interface KerNotificationAdapter {
  /** Asks the user for permission to show notifications. Resolves true when granted. */
  requestPermission: () => Promise<boolean>;
  /** This device's token for the service the adapter wraps, and which service that is. Null when there is none. */
  getToken: () => Promise<{ token: string; provider: KerPushProvider } | null>;
  /**
   * Calls `handler` with a notification's `data` when the user taps it, including the tap that launched the app.
   * Returns a function that stops listening. Kerabie notifications carry `conversationId` and `orgId` in `data`.
   */
  onTap: (handler: (data: Record<string, unknown>) => void) => Promise<() => void> | (() => void);
}

export interface KerNotificationConfig {
  /** The push service to use. Defaults to Expo. Create it once, outside your component. */
  adapter?: KerNotificationAdapter;
  /** Called after a token has been registered with Kerabie. */
  onTokenRegister?: (token: string, provider: KerPushProvider) => void;
}

/** One question on the pre-chat form (dashboard: Messages > Pre-chat form). name/email/phone are the contact's own fields; other keys become custom attributes. */
export interface KerEnrichmentField {
  key: string;
  label: string;
  type: 'text' | 'email' | 'phone' | 'number' | 'textarea' | 'select';
  required: boolean;
  placeholder?: string;
  options?: string[];
}

export interface KerChatSettings {
  /** Widget title shown in ChatScreen's own header — falls back to the org's dashboard-configured Widget Name (ChatWidget.name) when unset. */
  name?: string;
  welcomeMessage?: string;
  offlineMessage?: string;
  showBranding?: boolean;
  /** Show the "agent is typing" indicator — mirrors the dashboard's ChatWidget.typingIndicator. */
  typingIndicator?: boolean;
  enableFileAttachments?: boolean;
  enableVoiceMessages?: boolean;
  /** Whether the AI chatbot can reply when no agent is online — mirrors ChatWidget.chatbotEnabled. Gates the offline pre-chat capture form in ChatScreen. */
  chatbotEnabled?: boolean;
  /** Off hides past conversations (the Chat tab then offers only a new chat). Mirrors ChatWidget.chatHistoryEnabled. */
  chatHistoryEnabled?: boolean;
  /** 'single' = one continuous chat; the header menu (settings) only shows when showMenu is on. Mirrors ChatWidget.layout/showMenu. */
  layout?: 'full' | 'single';
  showMenu?: boolean;
  /** The org's logo, shown in the Home header. */
  logoUrl?: string | null;
  /** Show the Home / Chat / Help tab bar even in the 'single' layout. Mirrors ChatWidget.showNavigation. */
  showNavigation?: boolean;
  /** Home header greeting. `greetingText` falls back to the default; `{{name}}` is the visitor's first name. */
  showGreeting?: boolean;
  greetingText?: string | null;
  /** The "We reply in minutes" chip in the Home header. */
  showStatusChip?: boolean;
  statusChipText?: string | null;
  /** 'searchbar' = render <KerAbieSearchBar /> instead of the floating bubble. Mirrors ChatWidget.launcherType. */
  launcherType?: 'bubble' | 'searchbar';
  searchbarPlaceholder?: string;
  /** Ask visitors the pre-chat form's questions before their first message. Mirrors ChatWidget.customerEnrichmentEnabled/Form. */
  customerEnrichmentEnabled?: boolean;
  customerEnrichmentForm?: { fields: KerEnrichmentField[] } | null;
  /** The org's guided flow opens the chat with this question and its buttons. Mirrors the widget's guidedGreeting. */
  guidedGreeting?: KerGuidedGreeting | null;
}

export interface KerAbieProviderProps {
  widgetKey: string;
  /**
   * The AI agent of your app: who is signed in, the screens your app can show and the things it can do for the agent.
   * Works in the chat everywhere, including Expo Go. See `KerAbieAgentConfig`.
   */
  agent?: KerAbieAgentConfig;
  appName?: string;
  appVersion?: string;
  appBuild?: string;
  openMode?: OpenMode;
  user?: KerUser;
  theme?: KerTheme;
  position?: BubblePosition;
  /** See `KerBubbleOffset`. */
  offset?: KerBubbleOffset;
  defaultOpen?: boolean;
  hideFloatingButton?: boolean;
  /**
   * Called when the SDK needs to open a screen in your app's navigator. This is the only navigation hook: call
   * `router.push(...)` (Expo Router) or `navigation.navigate(...)` (React Navigation) from it.
   * Only called when openMode='push'; without it the chat opens inline.
   */
  onNavigate?: (route: KerNavigationRoute) => void;
  onOpenChat?: () => void;
  onCloseChat?: () => void;
  /**
   * The app's current screen path (for example Expo Router's `usePathname()`).
   * Campaigns can be limited to certain screens ("On pages" in the dashboard); without this,
   * only campaigns for every screen are shown.
   */
  screen?: string;
  /**
   * A campaign button can open your Knowledge Base. Chat has no built-in screen for it, so the
   * app decides where it goes (e.g. `router.push('/help')`); without this the chat opens instead.
   */
  onOpenKnowledgeBase?: () => void;
  /**
   * Shown in the chat header, next to Settings. Pass `<KerAbieCallButton variant="icon" />` from
   * 'react-native-kerabie-helpdesk/calls' to put call buttons in the chat. It is a prop, not an import, so the main
   * package never loads the call libraries.
   */
  callAction?: React.ReactNode;
  notifications?: KerNotificationConfig;
  chatSettings?: KerChatSettings;
  children: React.ReactNode;
}

export interface KerAbieContextValue {
  /** The screens the AI agent asked for, drawn inside the chat window so they appear over it. */
  agentElement?: React.ReactNode;
  // Chat state
  isOpen: boolean;
  open: () => void;
  close: () => void;
  toggle: () => void;
  unreadCount: number;
  /** The visitor's past and open conversations, newest first. Empty when the org turned chat history off. */
  conversations: KerConversationSummary[];
  /** False until the first answer (or remembered list) is in, so screens show a skeleton rather than "no chats". */
  conversationsLoaded: boolean;
  currentConversation: KerConversation | null;
  /** A conversation a push tap or deep link asked for; the widget opens on it, then clears this. */
  chatTarget: number | null;
  clearChatTarget: () => void;
  /** Switches the chat to an empty draft; the conversation is only created once the first message is sent. */
  startNewConversation: () => void;
  /** Switches the chat to one of `conversations` and loads its messages. */
  openConversation: (id: number) => Promise<void>;
  /** Pulls the conversation list again. */
  refreshConversations: () => Promise<void>;
  /** The visitor is looking at this conversation: what the team said so far no longer counts as unread. */
  markConversationRead: (id: number) => void;
  /** The identified user's name, used to fill {{name}} in the welcome message. */
  visitorName: string;
  messages: KerMessage[];
  /** `choice` marks a tap on a guided flow's button; `body` is then the button's label. */
  sendMessage: (body: string, attachments?: KerAttachment[], choice?: { flowId: string; choiceId: string }) => Promise<void>;
  retryMessage: (msg: KerMessage) => Promise<void>;
  /** Set once the customer writes in another language than the team's: the one-time offer to read replies in it. */
  langSuggestion: { conversationId: number; lang: string; name: string } | null;
  /** The language the customer chose to read replies in; null until they choose (replies then arrive as written). */
  replyLang: string | null;
  /** Accepts (true) or declines (false) the offer; accepting later turns translation of replies on. */
  answerLangOffer: (accept: boolean) => Promise<void>;
  /** Turns replies in the customer's language on or off again (the offer itself is only made once). */
  setReplyLanguage: (on: boolean) => Promise<void>;
  /** "Translate" on one reply into the customer's language; null when it is already in it. */
  translateMessage: (msg: KerMessage) => Promise<string | null>;
  /** Asks again for the guided flow's opening question for the screen the visitor is on now (it can differ by page). */
  refreshGreeting: () => Promise<void>;
  isTyping: boolean;
  /** True while the typing indicator is the AI chatbot (not a human agent) — ChatScreen shows the thinking orb for it. */
  isAiTyping: boolean;
  onlineAgents: number;
  isConnected: boolean;

  // User identity
  currentUser: KerUser | null;
  setUser: (user: KerUser) => void;
  /** Call when the person signs out of the app: their chat session is dropped, its notifications stop, and the next person starts a new one. */
  logout: () => Promise<void>;
  updateAttribute: (key: string, value: string) => void;

  // App identity
  appName: string;
  appVersion: string;
  appBuild: string;
  setAppVersion: (v: string) => void;

  // Notifications
  hasNotificationPermission: boolean;
  requestNotificationPermission: () => Promise<boolean>;
  registerNotificationToken: (token: string, provider?: KerPushProvider) => void;

  /** Text handed to ChatScreen when the search-bar launcher opens the chat (any staged attachment goes with it). */
  chatDraft: { text: string } | null;
  openWithDraft: (draft: { text: string }) => void;
  clearChatDraft: () => void;
  /** Text a "get help with this" tap leaves in the message box of the new chat, for the customer to add to and send. */
  chatPrefill: { text: string } | null;
  clearChatPrefill: () => void;

  // Contextual chat
  openWithContext: (context: KerChatContext) => void;

  // Config
  callAction: React.ReactNode;
  config: Required<Pick<KerAbieProviderProps, 'openMode' | 'position' | 'hideFloatingButton' | 'offset'>> & {
    theme: KerTheme;
    widgetKey: string;
    /** From /public/widget/init — gates whether the host app should show a ticket entry point at all. */
    ticketsEnabled: boolean;
    /** From /public/widget/init — the dashboard has calls on and the plan still has minutes. Used by the optional calls entry point. */
    callsEnabled: boolean;
    /** From /public/widget/init — the plan includes AI minutes and some are left. Gates the live voice orb; no dashboard switch is needed. */
    aiVoiceEnabled: boolean;
    videoCallsEnabled: boolean;
    /** The pre-chat form the org set up (Messages > Pre-chat form), asked before a chat and before a call. */
    customerEnrichmentEnabled: boolean;
    customerEnrichmentForm: { fields: KerEnrichmentField[] } | null;
    /** /public/widget/init has answered — launchers render nothing before this. */
    configReady: boolean;
    launcherType: 'bubble' | 'searchbar';
    searchbarPlaceholder: string;
  };
}

/**
 * Contextual payload for opening chat with pre-loaded context.
 * Shown to the agent as context alongside the conversation.
 *
 * @example – product click
 * openWithContext({ type: 'product', id: 'sku_123', title: 'Blue Sneakers', data: { price: 4500 } })
 *
 * @example – order inquiry
 * openWithContext({ type: 'order', id: 'ORD-2024-001', title: 'Order #2024-001', data: { status: 'shipped' } })
 *
 * @example – fintech transaction
 * openWithContext({ type: 'transaction', id: 'TXN-987', title: '₦5,000 Transfer', data: { status: 'failed' } })
 *
 * @example – ride sharing
 * openWithContext({ type: 'ride', id: 'RIDE-456', title: 'Trip to Airport', data: { driver: 'John' } })
 */
export interface KerChatContext {
  type: 'order' | 'product' | 'transaction' | 'ride' | 'errand' | 'booking' | 'custom';
  id?: string;                      // external reference ID
  title?: string;                   // human-readable label shown to the agent
  data?: Record<string, any>;       // arbitrary key-value payload
  openChat?: boolean;               // auto-open the chat UI (default: true)
  /** Text for the message box of the new chat that opens. Default: what it is about and its main details, built from the fields above. */
  message?: string;
}
