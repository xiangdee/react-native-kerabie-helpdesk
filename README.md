# react-native-kerabie-helpdesk

Embed the [Kerabie](https://kerabie.com) help desk into any React Native or Expo app.
Full TypeScript support, real-time chat, push notifications, contextual help, and multi-app analytics.

## Contents

- [Installation](#installation)
- [Provider setup](#provider-setup)
- [KerAbieProvider props](#kerAbieProvider-props)
- [Hooks](#hooks)
  - [useKerAbieChat](#usekerAbieChat)
  - [useKerAbieUser](#usekerAbieUser)
  - [useKerAbieApp](#usekerAbieApp)
  - [useKerAbieNotifications](#usekerAbieNotifications)
- [Components](#components)
  - [KerAbieFloatingButton](#kerAbieFloatingButton)
  - [KerAbieWidget](#kerAbieWidget)
  - [KerAbieChatScreen](#kerAbieChatScreen)
- [The widget](#the-widget)
- [Types](#types)
- [Open modes in depth](#open-modes-in-depth)
- [Campaigns](#campaigns)
- [Calls (optional)](#calls-optional)
- [Notification setup](#notification-setup)
  - [Android — register channels first](#android--register-channels-first)
  - [One-call setup](#one-call-setup)
- [Contextual chat](#contextual-chat)
  - [Product click](#product-click)
  - [Order inquiry](#order-inquiry)
  - [Fintech transaction](#fintech-transaction)
  - [Ride sharing](#ride-sharing)
- [User identity](#user-identity)

---

## Installation

```bash
# Expo managed workflow
npx expo install react-native-kerabie-helpdesk @react-native-async-storage/async-storage

# Bare React Native
npm install react-native-kerabie-helpdesk @react-native-async-storage/async-storage
npx pod-install
```

Optional peer dependencies (only install what you use):

```bash
# Required for openMode="sheet"
npx expo install @gorhom/bottom-sheet react-native-reanimated react-native-gesture-handler

# Required for push notifications
npx expo install expo-notifications
```

---

## Provider setup

`KerAbieProvider` must be an **ancestor** of every component that calls a `useKerAbie*` hook.
Place it below your gesture/safe-area wrappers but above your navigation stack.

### Expo Router (`app/_layout.tsx`)

```tsx
import { Stack } from 'expo-router'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { KerAbieProvider } from 'react-native-kerabie-helpdesk'
import Constants from 'expo-constants'

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <KerAbieProvider              {/* ← below gesture/safe-area */}
          widgetKey="wk_yourorg_123"
          appName="My App"
          appVersion={Constants.expoConfig?.version ?? '1.0.0'}
          openMode="modal"
        >
          <Stack />                   {/* ← above navigation */}
        </KerAbieProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}
```

### React Navigation (`App.tsx`)

For `openMode="push"`, `KerAbieProvider` must be **inside** `NavigationContainer`.
For `openMode="modal"` it can go either side, but inside is safer.

```tsx
import { NavigationContainer } from '@react-navigation/native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { KerAbieProvider } from 'react-native-kerabie-helpdesk'

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <NavigationContainer>
        <KerAbieProvider widgetKey="wk_yourorg_123" appName="My App" appVersion="1.0.0">
          <MyRootNavigator />
        </KerAbieProvider>
      </NavigationContainer>
    </GestureHandlerRootView>
  )
}
```

---

## KerAbieProvider props

### Required

| Prop | Type | Description |
| ---- | ---- | ----------- |
| `widgetKey` | `string` | Your widget key from Kerabie dashboard → Settings → Chat Widget. Format: `wk_yourorg_xxx`. |
| `children` | `ReactNode` | Your app tree. |

### App identity

| Prop | Type | Default | Description |
| ---- | ---- | ------- | ----------- |
| `appName` | `string` | device package name | Human-readable app name shown in the agent sidebar and analytics filters (e.g. `"Delivery App"`). |
| `appVersion` | `string` | `"0.0.0"` | Semver string. Use `Constants.expoConfig?.version` to set automatically. |
| `appBuild` | `string` | `""` | iOS build number or Android `versionCode`. |

### Open mode

| Prop | Type | Default | Description |
| ---- | ---- | ------- | ----------- |
| `openMode` | `"modal" \| "sheet" \| "push"` | `"modal"` | How the chat screen opens. See [Open modes in depth](#open-modes-in-depth). |
| `onNavigate` | `(route: KerNavigationRoute) => void` | — | Used when `openMode="push"`. The SDK calls it, and your app opens the chat in its own navigator. |
| `onOpenChat` | `() => void` | — | Called when chat opens. Use with `openMode="custom"` to navigate yourself. |
| `onCloseChat` | `() => void` | — | Called when chat closes. |

### Floating button

| Prop | Type | Default | Description |
| ---- | ---- | ------- | ----------- |
| `position` | `"bottom-right" \| "bottom-left" \| "top-right" \| "top-left"` | `"bottom-right"` | Position of the auto-rendered floating button. |
| `offset` | `{ x?: number; y?: number }` | `{}` | Nudges the launcher (and the campaign banner/search bar stacked off it) off its corner, in points — e.g. to clear a bottom tab bar. `y` pushes it further from the top/bottom edge, `x` further from the left/right edge; positive always means "further from the near edge", regardless of which corner `position` is. |
| `defaultOpen` | `boolean` | `false` | Open the chat immediately on mount. |
| `hideFloatingButton` | `boolean` | `false` | Hide the auto-rendered button. Use your own trigger with `useKerAbieChat().open()`. |

### Live voice with the orb

A second way to talk to the AI agent, quicker than a call. The customer's speech goes to Kerabie over the chat's own connection, the agent answers at once, and a panel at the bottom of the screen shows an orb that moves with the voices and what is being said. The app above stays visible and usable.

```tsx
import { KerAbieVoicePanel, useKerAbieVoice } from 'react-native-kerabie-helpdesk/voice'

<KerAbieVoicePanel name="Kerabie Agent">      // once, inside KerAbieProvider: wrap your app (navigation and all)
  <YourNavigator />                            // the app shrinks above the panel, so nothing the AI shows is covered
</KerAbieVoicePanel>

const voice = useKerAbieVoice()               // { available, active, activity, lines, start, stop, ... }
if (voice.available) <Button title="Talk to Kerabie Agent" onPress={voice.start} />
```

It uses the provider's `agent` prop (the signed-in customer's token, your screens and your actions). Install `@kerabie/realtime-audio` and make one development build (not Expo Go). It counts against the plan's AI call minutes. Pass `otherCallActive` to `useKerAbieVoice` while your own call is going on.

## User identity

| Prop | Type | Description |
| ---- | ---- | ----------- |
| `user` | `KerUser` | Initial visitor identity. Can also be set at runtime with `useKerAbieUser().setUser()`. |

### Appearance

All fields inside the `theme` object are optional.

| Field | Type | Default | Description |
| ----- | ---- | ------- | ----------- |
| `theme.primaryColor` | `string` | `"rgb(78 121 105)"` | Accent colour for buttons, links, and agent bubbles. |
| `theme.backgroundColor` | `string` | `"#ffffff"` | Chat screen background. |
| `theme.textColor` | `string` | `"#0f172a"` | Body text colour. |
| `theme.bubbleColor` | `string` | same as `primaryColor` | Floating button background colour. |
| `theme.bubbleIcon` | `ImageSourcePropType` | chat icon | Custom floating button icon. |
| `theme.bubbleSize` | `number` | `56` | Floating button diameter in points. |
| `theme.fontFamily` | `string` | system default | Font family applied to all widget text. |
| `theme.agentBubbleColor` | `string` | `"#f1f5f9"` | Background colour of agent message bubbles. |
| `theme.userBubbleColor` | `string` | same as `primaryColor` | Background colour of visitor message bubbles. |

### Chat settings (override dashboard)

| Field | Type | Description |
| ----- | ---- | ----------- |
| `chatSettings.welcomeMessage` | `string` | Text shown before the first message. `{{name}}` is replaced by the identified user's first name (dropped when unknown). |
| `chatSettings.offlineMessage` | `string` | Placeholder shown in the input when disconnected. |
| `chatSettings.showBranding` | `boolean` | Show "Powered by Kerabie" footer (Pro feature: set to `false` to hide). |
| `chatSettings.enableFileAttachments` | `boolean` | Allow visitors to send file attachments. |
| `chatSettings.enableVoiceMessages` | `boolean` | Allow visitors to record voice messages. |
| `chatSettings.layout` | `"full" \| "single"` | `full` has the Home / Chat / Help tabs and a list of conversations; `single` opens straight on one continuous chat. Set in the dashboard. |
| `chatSettings.showNavigation` | `boolean` | Show the tab bar in the `single` layout too. |
| `chatSettings.chatHistoryEnabled` | `boolean` | Off hides past conversations: the Chat tab then only offers a new chat. |
| `chatSettings.logoUrl` | `string` | Logo in the Home header. |
| `chatSettings.showGreeting` / `greetingText` | `boolean` / `string` | The Home header greeting. `{{name}}` is replaced by the visitor's first name. |
| `chatSettings.showStatusChip` / `statusChipText` | `boolean` / `string` | The "We reply in minutes" chip in the Home header. |

### Notifications

Kerabie keeps one push token per visitor session, so the app uses **one push service**. Expo is built in. For Firebase or anything else, pass your own adapter.

| Field | Type | Description |
| ----- | ---- | ----------- |
| `notifications.adapter` | `KerNotificationAdapter` | The push service. Defaults to `expoNotificationAdapter()`. Create it once, outside your component. |
| `notifications.onTokenRegister` | `(token: string, provider: KerPushProvider) => void` | Called after the token is registered with Kerabie. |

An adapter has three methods:

```ts
interface KerNotificationAdapter {
  requestPermission: () => Promise<boolean>;
  getToken: () => Promise<{ token: string; provider: 'expo' | 'fcm' } | null>;
  onTap: (handler: (data: Record<string, unknown>) => void) => Promise<() => void> | (() => void);
}
```

`onTap` calls the handler with the notification's `data` when the user taps it, including the tap that launched the app. Kerabie notifications carry `conversationId` and `orgId` in `data`, and the SDK opens that conversation.

```tsx
import { expoNotificationAdapter } from 'react-native-kerabie-helpdesk';

const adapter = expoNotificationAdapter({ projectId: 'your-expo-project-id' });

<KerAbieProvider widgetKey="wk_xxx" notifications={{ adapter }}>
```

---

## Hooks

All hooks must be called inside a component that is a descendant of `KerAbieProvider`.

### useKerAbieChat

Primary hook for controlling the chat and reading its state.

```tsx
const {
  isOpen,           // boolean       — is the chat screen currently visible?
  open,             // () => void    — open the chat
  close,            // () => void    — close the chat
  toggle,           // () => void    — toggle open/close
  unreadCount,      // number        — messages received while chat was closed
  conversations,    // KerConversationSummary[]  — visitor's conversation list (newest first)
  conversationsLoaded,  // boolean     — the list has been loaded at least once
  startNewConversation, // () => void  — switch to an empty draft chat
  openConversation,     // (id: number) => Promise<void>  — switch to a listed chat and load its messages
  refreshConversations, // () => Promise<void>  — reload the list
  markConversationRead, // (id: number) => void  — the visitor is viewing it: earlier replies stop counting as unread
  currentConversation,  // KerConversation | null
  messages,         // KerMessage[]  — messages in the active conversation
  sendMessage,      // (body: string, attachments?: KerAttachment[]) => Promise<void>
  isTyping,         // boolean       — an agent is currently typing
  onlineAgents,     // number        — agents currently online
  isConnected,      // boolean       — socket connected to Kerabie
} = useKerAbieChat()
```

**Example — custom help button with unread badge:**

```tsx
function HelpButton() {
  const { open, unreadCount } = useKerAbieChat()
  return (
    <Pressable onPress={open}>
      <Text>Help</Text>
      {unreadCount > 0 && <Text>{unreadCount}</Text>}
    </Pressable>
  )
}
```

---

### useKerAbieUser

Manage visitor identity. Call `setUser` after login and `logout` after logout.

```tsx
const {
  currentUser,      // KerUser | null — currently identified visitor
  setUser,          // (user: KerUser) => void
  logout,           // () => Promise<void> — the person signed out: drops their chat session, starts a new one
  updateAttribute,  // (key: string, value: string) => void
} = useKerAbieUser()
```

`KerUser` fields:

| Field | Type | Description |
| ----- | ---- | ----------- |
| `id` | `string` | Your internal user ID. **Always send it.** It is how Kerabie knows two sign-ins are the same person or two different people. |
| `name` | `string` | Visitor name shown to agents. |
| `email` | `string` | Visitor email. |
| `phone` | `string` | Visitor phone number. |
| `role` | `string` | e.g. `"customer"`, `"driver"`, `"admin"`. |
| `avatarUrl` | `string` | Optional https link to the user's picture. Kerabie fetches it once, keeps its own resized copy and shows that to your team (never your link). Without it, agents see initials. |
| `customAttributes` | `Record<string, string>` | Any extra key-value pairs shown in the agent sidebar. |

**Example:**

```tsx
const { setUser, logout, updateAttribute } = useKerAbieUser()

// On login
setUser({ id: 'u_123', name: 'Ada Obi', email: 'ada@example.com', role: 'customer' })

// Attach live context — appears in agent sidebar immediately
updateAttribute('plan', 'pro')
updateAttribute('last_order', '#ORD-4521')

// On logout
await logout()
```

---

### useKerAbieApp

Read or update app identity at runtime (e.g. after an OTA update changes the version).

```tsx
const {
  appName,        // string
  appVersion,     // string
  appBuild,       // string
  setAppVersion,  // (v: string) => void
} = useKerAbieApp()
```

---

### useKerAbieNotifications

Manage Expo push notification permissions and token registration.

```tsx
const {
  hasPermission,    // boolean        — user has granted push permission
  requestPermission,// () => Promise<boolean> — request OS permission
  registerToken,    // (token: string) => void — send token to Kerabie backend
} = useKerAbieNotifications()
```

**Example — full push setup alongside your existing notification config:**

```tsx
// Must be called inside a component that is inside KerAbieProvider
function NotificationSetup() {
  const { requestPermission, registerToken } = useKerAbieNotifications()

  useEffect(() => {
    requestPermission().then(async (granted) => {
      if (!granted) return
      const { data: token } = await Notifications.getExpoPushTokenAsync()
      registerToken(token)
    })
  }, [])

  return null
}

// In your layout, render it as a sibling of your navigation stack:
<KerAbieProvider widgetKey="..." appName="My App" appVersion="1.0.0">
  <NotificationSetup />
  <Stack />
</KerAbieProvider>
```

> `NotificationSetup` must be **inside** `KerAbieProvider` so `useKerAbieNotifications()` can access the context.

---

## Components

### KerAbieFloatingButton

The floating chat bubble. Rendered automatically by the provider unless `hideFloatingButton` is set. Use this component directly if you need to render it in a specific place (e.g. inside a tab bar).

```tsx
import { KerAbieFloatingButton } from 'react-native-kerabie-helpdesk'

<KerAbieFloatingButton
  size={56}           // number — button diameter, default 56
  badgeColor="#ef4444"// string — unread badge colour, default red
  style={styles.btn}  // ViewStyle — additional positioning/style
/>
```

| Prop | Type | Default | Description |
| ---- | ---- | ------- | ----------- |
| `size` | `number` | `56` | Button diameter in points. |
| `badgeColor` | `string` | `"#ef4444"` | Unread count badge background colour. |
| `style` | `ViewStyle` | — | Extra style applied to the wrapper `View`. |

---

### KerAbieWidget

The whole widget: Home, Chat, Help and Tickets behind a bottom tab bar (see [The widget](#the-widget)). Used automatically by the provider for `openMode="modal"` and `"sheet"`. Use it directly when `openMode="push"` and you render it in your own navigator screen.

```tsx
import { KerAbieWidget } from 'react-native-kerabie-helpdesk'

<KerAbieWidget onClose={() => router.back()} theme={{ primaryColor: '#6d28d9' }} />
```

| Prop | Type | Required | Description |
| ---- | ---- | -------- | ----------- |
| `onClose` | `() => void` | Yes | Called when the user taps the close button. |
| `theme` | `KerTheme` | No | Theme override (merged with provider theme). |
| `chatSettings` | `KerChatSettings` | No | Override welcome/offline messages and the other chat settings. |

---

### KerAbieChatScreen

Just the chat screen, without the tabs. Use it when you want your own navigation around the chat. Used automatically by the provider for `openMode="modal"`. Use it directly when `openMode="push"` and you render it in your own navigator screen.

```tsx
import { KerAbieChatScreen } from 'react-native-kerabie-helpdesk'

<KerAbieChatScreen
  onClose={() => navigation.goBack()}
  theme={{ primaryColor: '#6d28d9' }}
/>
```

| Prop | Type | Required | Description |
| ---- | ---- | -------- | ----------- |
| `onClose` | `() => void` | Yes | Called when the user taps the close/back button. |
| `theme` | `KerTheme` | No | Theme override (merged with provider theme). |
| `chatSettings` | `KerChatSettings` | No | Override welcome/offline messages. |

---

## The widget

Opening the chat (the floating button, `open()`, a campaign or a notification tap) shows the same widget as the Kerabie web chat, in the org's colours, logo and wording from the dashboard:

| Tab | What it has |
| --- | ----------- |
| **Home** | Header with logo, status chip and greeting, search, featured products (tap one for its sheet and a link to the store), suggested articles and an "Ask our AI / Chat with us" card. |
| **Chat** | The `full` layout lists the visitor's conversations with a **New chat** button; the `single` layout opens one continuous chat with the recent history. |
| **Help** | Download or email a transcript, download or delete the visitor's data, and the most useful articles as FAQs. |
| **Tickets** | Only when tickets are on for the widget. |

A tapped push notification or `<your-scheme>://conversation/:id` link opens the widget on that conversation. With `layout: "single"` the tab bar is hidden unless `showNavigation` is on.

The widget's icons are drawn by the package itself, so there is no icon or SVG dependency to install.

Articles open in a bottom sheet and are drawn by the package too (headings, bold, italic, underline, links, lists, quotes, code, images and tables, with entities such as `&nbsp;` decoded), so there is no HTML renderer to install. When an AI reply cites an article it shows as a tappable card with the article's picture and the start of its text.

---

## Types

```tsx
import type {
  KerAbieProviderProps,
  KerUser,
  KerTheme,
  KerChatSettings,
  KerNotificationConfig,
  KerMessage,
  KerAttachment,
  KerConversation,
  KerConversationSummary,
  KerNotification,
  OpenMode,          // "modal" | "sheet" | "push"
  BubblePosition,    // "bottom-right" | "bottom-left" | "top-right" | "top-left"
  KerNavigationRoute, // passed to onNavigate
} from 'react-native-kerabie-helpdesk'
```

#### `KerMessage`

| Field | Type | Description |
| ----- | ---- | ----------- |
| `id` | `number \| string` | Message ID. |
| `body` | `string` | Message text. |
| `createdAt` | `string` | ISO 8601 timestamp. |
| `senderType` | `"visitor" \| "agent" \| "bot"` | Who sent the message. |
| `senderName` | `string` | Display name (agents/bot only). |
| `senderAvatar` | `string` | Avatar URL. |
| `attachments` | `KerAttachment[]` | File/image attachments. |
| `status` | `"sent" \| "delivered" \| "read" \| "failed"` | Delivery status (visitor messages). |

#### `KerConversationSummary`

| Field | Type | Description |
| ----- | ---- | ----------- |
| `id` | `number` | Conversation ID. |
| `name` | `string` | Who the visitor talked to. |
| `avatar` | `string \| null` | Avatar URL. |
| `lastMessage` | `string` | Preview of the latest message. |
| `lastMessageTime` | `string` | ISO timestamp. |
| `unreadCount` | `number` | Unread messages. |
| `isOnline` | `boolean` | The agent is online now. |

#### `KerConversation`

| Field | Type | Description |
| ----- | ---- | ----------- |
| `id` | `number` | Conversation ID. |
| `status` | `"open" \| "resolved" \| "closed"` | Current status. |
| `assignedAgent` | `{ id, name, avatar? }` | Assigned agent, if any. |
| `lastMessage` | `KerMessage` | Most recent message. |
| `unreadCount` | `number` | Unread message count. |
| `createdAt` | `string` | ISO timestamp. |
| `updatedAt` | `string` | ISO timestamp. |

#### `KerAttachment`

| Field | Type | Description |
| ----- | ---- | ----------- |
| `id` | `string` | Attachment ID. |
| `url` | `string` | Download/display URL. |
| `type` | `"image" \| "file" \| "audio" \| "video"` | Media type. |
| `name` | `string` | File name. |
| `size` | `number` | File size in bytes. |

---

## Open modes in depth

### `openMode="modal"` — recommended default

Renders a React Native `<Modal>` over your app. Works with **any** navigation setup, no extra configuration.

```tsx
<KerAbieProvider widgetKey="wk_xxx" openMode="modal">
  <YourApp />
</KerAbieProvider>
```

### `openMode="sheet"` — bottom sheet

Requires `@gorhom/bottom-sheet`. Chat slides up from the bottom; the content behind stays visible.

```bash
npx expo install @gorhom/bottom-sheet react-native-reanimated react-native-gesture-handler
```

```tsx
<KerAbieProvider widgetKey="wk_xxx" openMode="sheet">
  <YourApp />
</KerAbieProvider>
```

### `openMode="push"` — navigation stack

The SDK does not touch your navigator. With `openMode="push"` it calls `onNavigate`, and your app opens the chat screen itself. One hook works with every navigator, including Expo Router, which from SDK 56 no longer allows importing `@react-navigation/*` in app code.

**Expo Router:**
```tsx
import { router } from 'expo-router';

<KerAbieProvider
  widgetKey="wk_xxx"
  openMode="push"
  onNavigate={(route) =>
    router.push(route.type === 'conversation' ? `/chat/${route.conversationId}` : '/chat')
  }
>
  <Stack />
</KerAbieProvider>
```

**React Navigation:**
```tsx
<KerAbieProvider
  widgetKey="wk_xxx"
  openMode="push"
  onNavigate={(route) => navigationRef.current?.navigate('KerAbieChat', route)}
>
  <MyNavigator />
</KerAbieProvider>
```

You define the `/chat` route or the `KerAbieChat` screen yourself and render `KerAbieWidget` in it (or `KerAbieChatScreen` for the bare chat). Without `onNavigate`, the chat opens inline.

**Custom (any open mode) — control it yourself:**
```tsx
<KerAbieProvider
  widgetKey="wk_xxx"
  openMode="modal"
  hideFloatingButton
  onOpenChat={() => console.log('opened')}
  onCloseChat={() => console.log('closed')}
>
  <YourApp />
</KerAbieProvider>

// Then from any component:
const { open } = useKerAbieChat()
<Button onPress={open} title="Get Help" />
```

---

## Campaigns

Proactive messages you create in the dashboard (**Campaigns**) also appear in your app, above the launcher, with their button. The provider loads your live campaigns once per app launch; there is nothing to add to your code beyond the optional props below.

| Dashboard setting | In the app |
| ---- | ---- |
| Trigger **Page load** | Shown about 1.5 seconds after a screen appears (each time the `screen` prop changes). |
| Trigger **Time on page** | Shown after N seconds in the app. |
| Trigger **Scroll depth**, **Exit intent** | Website-only. These campaigns are not shown in apps. |
| **On pages** | Matched against the `screen` prop (for example Expo Router's `usePathname()`). Without the prop, only campaigns for every screen show. |
| **Audience** | New / returning means the first / a later app launch on this device; "hasn't chatted" checks this device's conversations; country is decided by the server from the device's IP. |
| **Frequency** | Remembered on the device: once per visitor, once per day, or once per app launch. |
| Button **Open chat** / **Open a link** | Opens the chat / the link in the browser. |
| Button **Open Knowledge Base** | Calls your `onOpenKnowledgeBase`; without it the widget opens on Home, where the articles are. |

```tsx
import { usePathname, router } from 'expo-router';

<KerAbieProvider
  widgetKey="wk_yourorg_xxx"
  screen={usePathname()}
  onOpenKnowledgeBase={() => router.push('/help')}
>
```

The `screen` prop is also sent to Kerabie, so agents see the screen the customer is on and the last few they visited, next to the app name, version, build and whether it is iOS or Android.

Campaign results (shown, opened, clicked, replied) are counted in the dashboard like they are for the website widget. Nothing pops up while the chat is open.

## Calls (optional)

Customers can call your team from the app: voice, and video if you turn it on. Everything below is optional. **Chat, tickets and notifications work without any of it, including in Expo Go.**

### What you need

- Calls turned on in the dashboard (**Settings, Calls**) and call minutes on your plan.
- A **development build**. Calls use native WebRTC code, so they do not run in Expo Go. When the packages are missing, or you are in Expo Go, you simply do not import the calls entry point and the app is unchanged.

### Install

```bash
npx expo install livekit-client @livekit/react-native @livekit/react-native-expo-plugin @livekit/react-native-webrtc @config-plugins/react-native-webrtc
```

Add the two plugins to `app.json`, then make a new development build:

```json
{
  "expo": {
    "plugins": ["@livekit/react-native-expo-plugin", "@config-plugins/react-native-webrtc"]
  }
}
```

On bare React Native, follow the [LiveKit React Native setup](https://github.com/livekit/client-sdk-react-native) for the Android and iOS native files instead.

The app must be allowed to use the microphone, and the camera if you use video: `RECORD_AUDIO` and `CAMERA` on Android, and a reason for `NSMicrophoneUsageDescription` and `NSCameraUsageDescription` on iOS. The phone asks the customer the first time.

### Use it

Calls come from a separate entry point, so the main package never loads the call libraries:

```tsx
import { KerAbieCallButton } from 'react-native-kerabie-helpdesk/calls'

// Anywhere inside <KerAbieProvider>. It renders nothing when calls are off or the plan has no minutes left.
<KerAbieCallButton label="Call us" />
<KerAbieCallButton label="Video call" video />
```

To put call buttons in the chat header itself (a phone, and a camera when video is on), pass the icon variant to the provider. It is a prop so the main package still never loads the call libraries:

```tsx
import { KerAbieCallButton } from 'react-native-kerabie-helpdesk/calls'

<KerAbieProvider widgetKey="..." callAction={<KerAbieCallButton variant="icon" />}>
```

The button opens a call screen that shows the queue position, ringing, the call itself (mute, camera, end) and how it ended.

For your own design, use the hook and the screen separately:

```tsx
import { useKerAbieCall, KerAbieCallModal } from 'react-native-kerabie-helpdesk/calls'

function Support() {
  const call = useKerAbieCall()
  return (
    <>
      {call.available && <Button title="Call support" onPress={() => call.start()} />}
      <KerAbieCallModal call={call} />
    </>
  )
}
```

| Member | Description |
| ---- | ---- |
| `available` | Calls are on in the dashboard and the plan has minutes. |
| `videoAvailable` | Video is on too. |
| `state.phase` | `idle`, `starting`, `waiting` (in the queue), `ringing`, `connected` or `ended`. |
| `state.queuePosition` | Your place in the queue while `waiting`. |
| `state.handler` | `HUMAN` or `AI`, once answered. |
| `state.endReason` | Why it ended: `hangup`, `cancelled`, `missed`, `limit` or `connection_lost`. |
| `start(video?)` | Starts a call. A customer who already has one is put back into it. |
| `hangUp()` | Ends the call, or cancels it before it is answered. |
| `dismiss()` | Closes the call screen after it ended. |

If you ask customers for their details before a chat (the pre-chat form in the dashboard), the call asks the same questions first, once. Pass `user` to `KerAbieProvider`, or call `setUser` after login, and a customer you have identified is never asked. On a video call the customer sees the agent, with their own camera as a small picture in the corner.

A call goes to every free agent at once; the first to answer wins. When nobody is free, the AI voice agent answers if you turned it on, and otherwise the customer waits in the queue and the call is marked missed after two minutes. A call you reopen the app into is picked up again.

## AI agent for your app (optional)

A voice agent inside your app that does things for your customers: show rice available in Warri, add it to the cart, ask for a saved address, book a pickup at a time they choose, check open orders and rides. It uses the tools you connect to Kerabie (an MCP server or your own endpoints) and asks your app to show screens instead of reading everything out. If it cannot help, it hands the customer to your team with a summary, so nobody repeats themselves.

### What you need

- Calls and the **AI voice agent** turned on in the dashboard, and call minutes on your plan.
- For **voice**, a **development build**, exactly like calls: the voice agent uses native WebRTC, so it does **not run in Expo Go**. In Expo Go, do not import `react-native-kerabie-helpdesk/calls`. The **chat** agent below needs no native code and runs in Expo Go.
- Your tools connected in the dashboard (**AI Tools, MCP servers**). For each tool, choose the route:
  - **Public**: needs no customer, for example searching products. Anyone can use it.
  - **Secure**: acts as the signed-in customer (cart, orders, addresses, pickups, payments). Kerabie sends their token to your server in the `X-Kerabie-User-Token` header, keeps it encrypted for the length of the call, and never shows it to the AI. Secure tools are only offered while someone is signed in.

### In the chat (works in Expo Go)

The same agent works in the chat window, typed instead of spoken, with no native code. Pass `agent` to the provider:

```tsx
<KerAbieProvider
  widgetKey="wk_yourorg_123"
  agent={{
    getUserToken: async () => auth.currentToken(),
    ui: { pick_saved_address: async ({ purpose }) => pickAddress(purpose) },
    actions: { add_to_cart: { description: 'Adds an item to the cart in the app', parameters: { type: 'object', properties: { itemId: { type: 'string' } }, required: ['itemId'] }, run: async ({ itemId }) => { cart.add(itemId); return 'Added to the cart' } } },
  }}
>
```

The token, screens and actions go along with each message. When the AI needs a screen or an action it asks the app over the chat connection, the screen opens over the chat window, and the answer goes back. Secure tools, the list, confirmation and address box, app actions and the handoff to your team all work the same as in voice. Without `agent` nothing changes.

### Voice (development build)

```tsx
import { KerAbieAgentButton } from 'react-native-kerabie-helpdesk/calls'

<KerAbieAgentButton
  name="Kerabie Agent" // optional, shown on the button and the call screen
  getUserToken={async () => auth.currentToken()} // omit, or return nothing, when nobody is signed in
  ui={{
    // Screens that need your data or your design. A list, a confirmation and an address box are built in.
    pick_saved_address: async ({ purpose }) => pickAddress(purpose),   // resolve with the address id, or 'none' to type a new one
    pick_schedule: async ({ purpose, earliest }) => pickDateTime(),    // resolve with an ISO 8601 date and time
    open_screen: async ({ screen }) => { navigation.navigate(screen); return 'opened' },
  }}
/>
```

Each handler shows your screen and resolves with the customer's answer, which the agent reads back. Throw if the customer closes it. The agent only uses the screens you register, so register what your app can show. The built-in ones are:

| Screen | Asked when | Answer |
| ---- | ---- | ---- |
| `show_items` | Several results (products, orders, rides) | The tapped id, or `none` |
| `confirm_action` | Before an order, booking or payment | `yes` or `no` |
| `request_address_input` | A new address is needed | The typed address |
| `pick_saved_address` | An address is needed (you provide it) | The address id, or `none` |
| `pick_schedule` | Something should happen at a time (you provide it) | ISO 8601 date and time |
| `open_screen` | The customer wants to see rather than hear (you provide it) | `opened` |

Addresses are never taken by voice, because speech recognition gets them wrong.

#### App actions

Some things happen on the device, not on your server: the cart held in your app's state, starting your own checkout. Register them as **actions**. Each one becomes a tool the agent can call (named `action_<name>`), runs in your app, and returns a short result the agent says back.

```tsx
<KerAbieAgentButton
  actions={{
    add_to_cart: {
      description: 'Adds an item to the cart in the app. Use it when the customer says to add something.',
      parameters: { type: 'object', properties: { itemId: { type: 'string' }, quantity: { type: 'number' } }, required: ['itemId'] },
      run: async ({ itemId, quantity = 1 }) => { cart.add(itemId, quantity); return `Added ${quantity} to the cart` },
    },
  }}
/>
```

Describe each action so the agent knows when to use it, validate the arguments in `run` (stock, price) and throw if it cannot do it. Before an action that places an order or costs money, the agent calls `confirm_action` first, so keep that screen available.

For your own design, use `useKerAbieAgent({ getUserToken, ui, actions })` and render `<KerAbieCallModal call={agent.call} inRoom={agent.inRoom} />`.

### Wake the agent by saying its name (optional)

Customers can start the voice agent by saying its name: "Kerabie Agent", "hi Kerabie Agent", "hello Ted". The name alone is enough; "hi", "hey" and "hello" before it are accepted. Small mishearings of a longer name are forgiven, and the name is whatever you call your agent, so it works for any name.

```tsx
import { useKerAbieAgent } from 'react-native-kerabie-helpdesk/calls'
import { useKerAbieWakeWord } from 'react-native-kerabie-helpdesk/wake'

const agent = useKerAbieAgent({ getUserToken, ui, actions })
useKerAbieWakeWord({
  name: 'Ted',                                   // the agent's name
  enabled: agent.call.state.phase === 'idle',    // never listen during a call
  onWake: agent.start,
})
```

What to know before you turn it on:

- It needs `expo-speech-recognition` and a **development build** (not Expo Go). Install it with `npx expo install expo-speech-recognition`, add its config plugin, and give the microphone and speech recognition permission reasons (`NSMicrophoneUsageDescription` and `NSSpeechRecognitionUsageDescription` on iOS). The customer is asked the first time.
- It listens **only while your app is open on screen**, never in the background. iOS does not allow background listening for this, and Android would need a permanent notification.
- By default it uses recognition that **runs on the phone**, so no audio leaves it. A phone that cannot do that does not listen (`state` is `unsupported`) unless you pass `onDeviceOnly: false`, which lets the phone's speech service process the audio.
- The microphone is on while it listens, so the system shows its microphone indicator and the battery is used. Offer it as a setting the customer turns on, not as the default.
- It can mishear, and it can wake when someone says the name in a conversation. Pass the spellings your engine produces in `aliases` if it keeps mishearing the name.
- Starting the call takes a second or two, so the agent greets the customer first. It stops listening the moment the name is heard, because the call needs the microphone.
- `state` tells you why it is not listening: `off`, `asking` (permission), `listening`, `denied` or `unsupported`.

### If your app already has LiveKit or another calling library

Reuse an existing LiveKit instead of installing a second copy, and keep `livekit-client` 2.23+, `@livekit/react-native` 3.1+ and `@livekit/react-native-webrtc` 150.1+. The SDK skips LiveKit's global setup when your app already did it. If your app manages LiveKit's audio session itself, pass `manageAudioSession={false}` to `KerAbieAgentButton` or `KerAbieCallButton` so a Kerabie call does not stop yours.

If the app uses another calling or WebRTC library (Zego, Agora, Twilio, Daily, plain `react-native-webrtc`), do not add LiveKit to it without testing: two WebRTC stacks can fail to build or clash at runtime. Use the chat agent (the provider's `agent` prop, no native code) first, then add voice as its own build.

### One call at a time

Two calls cannot share the microphone, and only your app can see its other calls (Zego, Agora, CallKeep, your own LiveKit). The SDK cannot detect them, so your app tells it, with one flag:

```tsx
<KerAbieAgentButton otherCallActive={otherCall?.status === 'answered'} />
useKerAbieWakeWord({ name: 'Ted', enabled: idle && !otherCall, onWake: agent.start })
```

How it should go:

1. The other call **rings**: show your own choice (answer or decline). Leave `otherCallActive` false. Nothing about the Kerabie call changes yet, so the customer decides.
2. The customer **answers** it: set `otherCallActive` to true. A Kerabie call in progress ends, with the message "This call ended because another call started" (`endReason` is `other_call`). An AI agent call loses nothing, because the customer can ask again when they are done.
3. While it is true, the Kerabie buttons are disabled, a new Kerabie call will not start, and the wake word should be off (pass `enabled: false`).
4. The other call **ends**: set it back to false.

What this does not do: it does not put a Kerabie call **on hold** and bring it back afterwards. A held call keeps running on Kerabie's side (the minutes count, and the person or the AI on the other end hears silence), and holding audio correctly differs on every phone, so it ends instead. If you never set the flag, nothing stops two calls overlapping.

### Build the tools well

Tools are what make the agent useful, so give it everything it needs. Return short, plain results. Paginate lists. Make writes safe to repeat (an idempotency key). Accept times with a timezone and say what is available when a time is taken. Mark anything that changes something or touches the customer's own data as **secure**. The Kerabie MCP (`@kerabie/mcp`) has a build playbook with a checklist for scheduling, addresses, confirmations and support handoff: ask your coding agent to run `plan_agent_for_app`.

## Notification setup

Kerabie push notifications deep-link directly to the conversation that triggered them.

### Android — register channels first

> **Android 8+ (API 26+) requirement:** Without a registered notification channel, push notifications are **silently dropped**. You must call `NotificationService.setup()` before the provider renders.

```tsx
// app/_layout.tsx or App.tsx — BEFORE KerAbieProvider renders
import { NotificationService } from 'react-native-kerabie-helpdesk'

useEffect(() => {
  NotificationService.setup({
    projectId: 'your-expo-project-id',  // from app.json expo.extra.eas.projectId
  })
}, [])
```

This single call does everything:
1. Registers Android notification channels (`kerabie_messages`, `kerabie_visitor`, `kerabie_system`)
2. Requests OS permission from the user
3. Gets the Expo push token
4. Registers the token with the Kerabie API

### Custom Android channels

Override the default channels to match your app branding:

```tsx
import { NotificationService } from 'react-native-kerabie-helpdesk'
import type { KerAndroidChannel } from 'react-native-kerabie-helpdesk'

const MY_CHANNELS: KerAndroidChannel[] = [
  {
    channelId: 'support_chat',
    name: 'Support Messages',
    importance: 'high',
    sound: 'default',
    enableVibrate: true,
  },
]

NotificationService.setup({ channels: MY_CHANNELS })
```

### app.json — required config

```json
{
  "expo": {
    "android": {
      "permissions": ["NOTIFICATIONS"],
      "googleServicesFile": "./google-services.json"
    },
    "plugins": [
      ["expo-notifications", {
        "icon": "./assets/notification-icon.png",
        "color": "#4e7969",
        "defaultChannel": "kerabie_messages"
      }]
    ]
  }
}
```

### One-call setup

```tsx
import { NotificationService } from 'react-native-kerabie-helpdesk'

// In your root layout, before the provider:
useEffect(() => {
  NotificationService.setup({
    projectId: 'your-expo-project-id',
    onTokenReceived: (token) => console.log('Registered:', token),
  })
}, [])
```

### Manual setup (fine-grained control)

```tsx
import * as Notifications from 'expo-notifications'
import { useKerAbieNotifications } from 'react-native-kerabie-helpdesk'

// Set your global handler (module level, outside any component)
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
})

// Inside a component that is inside KerAbieProvider:
function NotificationSetup() {
  const { requestPermission, registerToken } = useKerAbieNotifications()

  useEffect(() => {
    requestPermission().then(async (granted) => {
      if (!granted) return
      const { data: token } = await Notifications.getExpoPushTokenAsync()
      registerToken(token)
    })
  }, [])

  return null
}
```

---

## Contextual chat

Open the chat widget with a pre-loaded context so agents immediately see what the user needs help with — without the user having to explain it.

Use `openWithContext` from `useKerAbieContext()` (or `useKerAbieChat()`). The context is sent to the Kerabie backend and shown to the agent in the conversation.

The tap opens a **new chat directly** (not the Home screen), with what it is about already in the message box: `I need help with <title> (ref <id>).` and the first six simple values of `data`, one per line. The customer adds what went wrong and sends it. To use your own wording, pass `message`; pass `openChat: false` to only record the context.

### Product click

```tsx
import { useKerAbieContext } from 'react-native-kerabie-helpdesk'

function ProductCard({ product }) {
  const { openWithContext } = useKerAbieContext()

  return (
    <Pressable onPress={() => openWithContext({
      type: 'product',
      id: String(product.id),
      title: product.name,
      data: {
        price: `₦${product.price}`,
        category: product.category,
        sku: product.sku,
      },
    })}>
      <Text>Ask about this product</Text>
    </Pressable>
  )
}
```

Agent sees: **"Product — Blue Sneakers"** with price, category, SKU.

### Order inquiry

```tsx
const { openWithContext } = useKerAbieContext()

<Button onPress={() => openWithContext({
  type: 'order',
  id: order.reference,
  title: `Order ${order.reference}`,
  data: {
    status: order.status,
    total: `₦${order.total}`,
    placedAt: order.createdAt,
    items: order.itemCount,
  },
})}>
  Get help with this order
</Button>
```

### Fintech transaction

```tsx
openWithContext({
  type: 'transaction',
  id: txn.id,
  title: `₦${txn.amount} ${txn.type}`,
  data: {
    status: txn.status,          // "failed", "pending", "success"
    recipient: txn.recipientName,
    narration: txn.narration,
    reference: txn.reference,
  },
})
```

### Ride sharing

```tsx
openWithContext({
  type: 'ride',
  id: ride.id,
  title: `Trip to ${ride.destination}`,
  data: {
    driver: ride.driverName,
    fare: `₦${ride.fare}`,
    status: ride.status,
    startedAt: ride.startedAt,
  },
})
```

### Context types

| `type` | Best for |
|---|---|
| `product` | E-commerce — user asking about an item |
| `order` | Order status, returns, refunds |
| `transaction` | Fintech — failed or disputed payment |
| `ride` | Ride-sharing — trip issue or complaint |
| `errand` | Delivery or logistics issue |
| `booking` | Appointment or reservation |
| `custom` | Anything else — set a descriptive `title` |

### Open without showing the chat

Pass `openChat: false` if you only want to set context (e.g. pre-load on screen mount) without immediately opening the widget:

```tsx
openWithContext({
  type: 'order',
  id: order.id,
  title: `Order ${order.reference}`,
  openChat: false,  // context is stored; chat opens later when user taps the button
})
```

---

## User identity

When a user logs in, call `setUser` so agents see who they're talking to:

```tsx
const { setUser, logout, updateAttribute } = useKerAbieUser()

// On login
setUser({
  id: currentUser.id,      // your internal ID
  name: currentUser.name,
  email: currentUser.email,
  role: 'customer',
  customAttributes: {
    plan: currentUser.plan,
    signedUpAt: currentUser.createdAt,
  },
})

// Add live context at any point (shows in agent sidebar immediately)
updateAttribute('cart_value', '₦12,500')
updateAttribute('last_error', 'CheckoutScreen: undefined is not an object')

// On logout — drops this person's chat session and starts a new one
await logout()
```

### One person per session

A chat session belongs to one person. Two things keep one person's chats from showing to the next:

- **Call `logout()` when someone signs out.** The session is dropped, its push notifications stop going to this phone, and the next person (or an anonymous visitor) starts a new session. If you pass the signed-in user as the `user` prop, set it to `undefined` at the same time.
- **Always send `id`.** The server remembers which `id` a session belongs to. If a different `id` arrives on it (for example the app was closed after a sign-out, or an older build kept the session), the server gives that person a new session and the SDK switches to it before anything is loaded. A session that belongs to someone is never handed to someone else, and an anonymous visitor who signs in keeps their chat.

Your `id` is trusted as sent. A signed identity is not needed for this, but it also means someone who sends another person's `id` from their own device gets a new empty session, never that person's chats.

If your app registers a push token, it is given to the new session automatically after a sign-out or a switch.

---

## Notification taps — opening the right conversation

When a user taps a Kerabie push notification, the SDK opens the chat on that conversation. **No app.json deep link or URL scheme setup is needed**: the notification's data already carries the `conversationId` (and the `orgId`), and `KerAbieProvider` listens for the tap, including the tap that launches the app from a closed state.

```tsx
// Once, at your app entry: ask for permission, get the Expo push token and register it with Kerabie
await NotificationService.setup({ projectId: 'your-expo-project-id' });
```

That is all. Notifications tapped while the app is in the foreground, in the background or closed all land on the right conversation.

### Links with your own scheme (optional)

If you also want a link such as `myapp://conversation/123` to open a conversation (from an email or another screen), use **your own app's scheme**, never `kerabie`. Register it the way your app already registers its scheme (in Expo, `"scheme": "myapp"` in `app.json`), then build links with:

```ts
KerAbieDeepLinkService.conversationUrl(123, 'myapp') // "myapp://conversation/123"
```

The provider accepts a conversation link with any scheme by default. To accept only yours, initialise the service with it:

```ts
KerAbieDeepLinkService.init({ scheme: 'myapp', onConversation: (id) => { /* open the chat */ } })
```

### What the push contains

Kerabie sends Expo pushes like this. Read `conversationId` and `orgId` from `data`; ignore the `url` field, it is only used by Kerabie's own app.

```json
{
  "to": "ExponentPushToken[...]",
  "title": "New message",
  "body": "You have a new message",
  "data": { "conversationId": 123, "orgId": 45 }
}
```

---

## License

MIT

## Building with an AI assistant

The [`@kerabie/mcp`](https://kerabie.com/docs/sdks/mcp) server gives Claude, Cursor and other MCP clients this package's docs and types, so they use the provider, hooks and components correctly instead of guessing. It needs no API key:

```json
{ "mcpServers": { "kerabie": { "command": "npx", "args": ["-y", "@kerabie/mcp"] } } }
```

Ask the assistant to use the `integrate_react_native` prompt, or the `get_integration_guide` and `get_sdk_types` tools.
