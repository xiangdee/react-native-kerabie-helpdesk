import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  FlatList,
  Linking,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useKerAbieContext } from '../provider/KerAbieContext';
import { personalize } from '../utils/personalize';
import { KerChatSettings, KerEnrichmentField, KerMessage, KerTheme, KerUser } from '../types';
import { PreChatForm } from './PreChatForm';
import { usePreChat } from '../hooks/usePreChat';
import { MessageBubble } from './MessageBubble';
import { TypingIndicator } from './TypingIndicator';
import { AiOrb } from './AiOrb';
import { GuidedChoices } from './GuidedChoices';
import { activeChoices } from '../utils/guidedChoices';
import { gradientColors } from './GradientLayer';
import { InputBar, PendingAttachment } from './InputBar';
import { ImageViewerModal } from './ImageViewerModal';
import { SettingsScreen } from './SettingsScreen';
import { KerModal } from './KerModal';
import { socketService } from '../services/socket.service';
import { AttachmentService } from '../services/attachment.service';
import { useAttachmentStaging } from '../hooks/useAttachmentStaging';
import { usePalette } from '../theme/palette';
import { useKeyboardInset } from '../hooks/useKeyboardInset';
import { Icon } from './Icon';

interface Props {
  onClose: () => void;
  theme: KerTheme;
  chatSettings?: KerChatSettings;
  /** Set when the chat sits inside the tabbed widget: shows a back arrow to Home, and settings live in the Help tab instead. */
  onBack?: () => void;
}

export function ChatScreen({ onClose, theme, chatSettings, onBack }: Props) {
  const ctx = useKerAbieContext();
  const { ref: kbRef, inset: kbInset } = useKeyboardInset();
  const listRef = useRef<FlatList>(null);
  const conversationId = ctx.currentConversation?.id ?? null;

  // While this chat is on screen everything in it counts as read, including replies that arrive meanwhile.
  const { markConversationRead } = ctx;
  const messageCount = ctx.messages.length;
  useEffect(() => {
    if (conversationId) markConversationRead(conversationId);
  }, [conversationId, messageCount, markConversationRead]);

  // conversationId is null until the visitor's first message creates the
  // conversation server-side (visitor:message without an id) — the composer
  // works either way. No explicit room-join is needed: the server joins the
  // visitor's socket to open conversations on visitor:init and to a new one
  // when it's created.

  // Composer text is owned here (rather than inside InputBar) so it can be
  // coordinated with pendingAttachment below — sending needs to combine
  // both into one ctx.sendMessage(body, attachments) call.
  const [text, setText] = useState('');
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleTyping = useCallback(
    (isTyping: boolean) => {
      if (conversationId) socketService.sendTyping(conversationId, isTyping);
    },
    [conversationId],
  );

  const handleChangeText = useCallback(
    (val: string) => {
      setText(val);
      handleTyping(true);
      if (typingTimer.current) clearTimeout(typingTimer.current);
      typingTimer.current = setTimeout(() => handleTyping(false), 1500);
    },
    [handleTyping],
  );

  // Picked-but-not-yet-sent attachment (WhatsApp-style): uploads in the background right after
  // picking, but sending waits for the visitor to press Send, so a caption can be typed
  // alongside it. Shared with the search-bar launcher (hooks/useAttachmentStaging).
  const {
    pendingAttachment, isUploading, attachmentError, staged,
    stageAttachment, removeAttachment, consumeAttachment, showAttachmentError, dismissAttachmentError,
  } = useAttachmentStaging();

  // In-app Photo/Document chooser (KerModal) — no native popup.
  const [showAttachChooser, setShowAttachChooser] = useState(false);

  // Handed over by the search-bar launcher. The visitor already pressed Send there, so the text
  // (plus any attachment already uploaded in the bar) goes out now — unless the pre-chat form still
  // has to collect their details, in which case the text waits in the composer.
  useEffect(() => {
    if (!ctx.chatDraft) return;
    const { text: draftText } = ctx.chatDraft;
    ctx.clearChatDraft();
    if (showPreChatForm) { setText(draftText); return; }
    if (staged) void sendNow(draftText.trim());
    else if (draftText.trim()) void sendNow(draftText.trim());
  }, [ctx.chatDraft]); // eslint-disable-line react-hooks/exhaustive-deps
  // A "get help with this" tap: what it is about waits in the message box for the customer to add to and send.
  useEffect(() => {
    if (!ctx.chatPrefill) return;
    setText(ctx.chatPrefill.text);
    ctx.clearChatPrefill();
  }, [ctx.chatPrefill]); // eslint-disable-line react-hooks/exhaustive-deps
  const handleAttach = useCallback(() => setShowAttachChooser((v) => !v), []);

  const pickAttachment = useCallback(
    async (kind: 'photo' | 'document') => {
      setShowAttachChooser(false);
      try {
        const file = kind === 'photo' ? await AttachmentService.pickImage() : await AttachmentService.pickDocument();
        await stageAttachment(file);
      } catch (err) {
        showAttachmentError(
          err instanceof Error ? err.message : kind === 'photo' ? 'Could not open photo library' : 'Could not open document picker',
        );
      }
    },
    [stageAttachment, showAttachmentError],
  );

  const sendNow = useCallback(async (body: string) => {
    if (pendingAttachment) {
      if (isUploading || !staged) return; // still uploading — Send stays disabled meanwhile
      const { file, uploaded } = staged;
      setText('');
      consumeAttachment();
      await ctx.sendMessage(body, [
        {
          id: `att_${Date.now()}`,
          // Local file:// URI — used only for this client's own optimistic
          // bubble. The attachment is private; `key` is what the server
          // actually needs to resolve a signed URL once the message sends.
          url: file.uri,
          key: uploaded.key,
          type: uploaded.mimeType.startsWith('image/') ? 'image' : 'file',
          name: uploaded.fileName,
        },
      ]);
      return;
    }

    if (!body) return;
    setText('');
    handleTyping(false);
    if (typingTimer.current) clearTimeout(typingTimer.current);
    ctx.sendMessage(body);
  }, [ctx, pendingAttachment, isUploading, staged, consumeAttachment, handleTyping]);

  const handleSend = useCallback(() => sendNow(text.trim()), [sendNow, text]);

  useEffect(() => {
    if (ctx.messages.length > 0) {
      listRef.current?.scrollToEnd({ animated: true });
    }
  }, [ctx.messages.length]);

  const palette = usePalette(theme);

  const [viewingImageUri, setViewingImageUri] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);

  const renderItem = ({ item }: { item: KerMessage }) => (
    <MessageBubble
      message={item}
      theme={theme}
      onRetry={item.status === 'failed' ? () => ctx.retryMessage(item) : undefined}
      onPressImage={setViewingImageUri}
      onTranslate={!ctx.replyLang && ctx.langSuggestion ? ctx.translateMessage : undefined}
    />
  );

  // Connection banner — shown once a drop has lasted 3s, so normal reconnects don't flash it.
  const [showOffline, setShowOffline] = useState(false);
  useEffect(() => {
    if (ctx.isConnected) { setShowOffline(false); return; }
    const t = setTimeout(() => setShowOffline(true), 3000);
    return () => clearTimeout(t);
  }, [ctx.isConnected]);

  // Pre-chat lead capture: no agent online AND no AI chatbot to fall back on
  // — the visitor has no way to get any reply right now, so ask for a way to
  // follow up. Opt-in (offlineFormEnabled, default off): some organisations
  // are offline more than they're online and don't want every visitor met by
  // a form. Mirrors the web widget's offline-gated enrichment form
  // (ChatScreen.vue's showEnrichmentForm/isOfflineNoBot).
  const isOfflineNoBot = ctx.onlineAgents === 0 && chatSettings?.chatbotEnabled !== true && chatSettings?.offlineFormEnabled === true;
  const preChat = usePreChat();
  const showPreChatForm =
    (chatSettings?.customerEnrichmentEnabled === true || isOfflineNoBot) && !preChat.alreadyAnswered && ctx.messages.length === 0;

  // Guided flow buttons: the greeting's, or those on the latest bot message until the visitor answers it.
  // The opening question can differ by screen: ask again for the one the visitor is on now, before they tap anything.
  useEffect(() => {
    if (ctx.messages.length === 0) void ctx.refreshGreeting();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const guided = activeChoices(ctx.messages, chatSettings?.guidedGreeting, !showPreChatForm);

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: palette.background }]}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: palette.border }]}>
        {showSettings || onBack ? (
          <TouchableOpacity onPress={() => (showSettings ? setShowSettings(false) : onBack?.())} style={styles.closeBtn} accessibilityLabel="Back">
            <Icon name="back" size={20} color={palette.textMuted} />
          </TouchableOpacity>
        ) : (
          <View style={[styles.headerDot, { backgroundColor: ctx.isConnected ? '#22c55e' : palette.textSubtle }]} />
        )}
        <View style={{ flex: 1 }}>
          <Text style={[styles.headerTitle, { color: palette.text, fontFamily: theme.fontFamily }]}>
            {showSettings ? 'Settings' : (chatSettings?.name ?? 'Support')}
          </Text>
          {!showSettings && (
            <Text style={[styles.headerSub, { color: palette.textMuted, fontFamily: theme.fontFamily }]}>
              {ctx.onlineAgents > 0 ? `${ctx.onlineAgents} agent${ctx.onlineAgents > 1 ? 's' : ''} online` : 'We\'ll reply soon'}
            </Text>
          )}
        </View>
        {!showSettings && ctx.callAction}
        {!onBack && !showSettings && (chatSettings?.layout !== 'single' || chatSettings?.showMenu) && (
          <TouchableOpacity onPress={() => setShowSettings(true)} style={styles.closeBtn} accessibilityLabel="Settings">
            <Icon name="user" size={19} color={palette.textMuted} />
          </TouchableOpacity>
        )}
        <TouchableOpacity onPress={onClose} style={styles.closeBtn} accessibilityLabel="Close">
          <Icon name="close" size={20} color={palette.textMuted} />
        </TouchableOpacity>
      </View>

      {showSettings ? (
        <SettingsScreen theme={theme} palette={palette} />
      ) : (
      <>
      {showOffline && (
        <View style={styles.offlineBanner} accessibilityRole="alert">
          <Text style={[styles.offlineBannerText, { fontFamily: theme.fontFamily }]}>
            Can't reach chat right now — reconnecting…
          </Text>
        </View>
      )}

      <View ref={kbRef} style={{ flex: 1, paddingBottom: kbInset }}>
        {ctx.messages.length === 0 && chatSettings?.guidedGreeting ? (
          // The org's guided flow opens the chat with a question and buttons. It is only on screen here; the server
          // saves it as the conversation's first message once a button is tapped.
          <View style={{ flex: 1, justifyContent: 'flex-end' }}>
            <MessageBubble
              message={{ id: 'guided-greeting', body: chatSettings.guidedGreeting.message, createdAt: new Date().toISOString(), senderType: 'bot' }}
              theme={theme}
              onPressImage={setViewingImageUri}
            />
          </View>
        ) : ctx.messages.length === 0 ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 }}>
            <View style={{ width: 52, height: 52, borderRadius: 26, marginBottom: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.surface }}>
              <Icon name="chat" size={24} color={palette.accent} />
            </View>
            <Text style={{ fontSize: 16, fontWeight: '600', color: palette.text, textAlign: 'center', fontFamily: theme.fontFamily }}>
              {personalize(chatSettings?.welcomeMessage ?? 'Hi there! How can we help you today?', ctx.visitorName)}
            </Text>
          </View>
        ) : (
          <FlatList
            ref={listRef}
            data={ctx.messages}
            keyExtractor={(item) => String(item.id)}
            renderItem={renderItem}
            contentContainerStyle={{ paddingVertical: 12 }}
            showsVerticalScrollIndicator={false}
            onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
          />
        )}

        {showPreChatForm && (
          <PreChatForm
            fields={preChat.fields}
            title={isOfflineNoBot ? "We're offline right now" : 'Before we start'}
            subtitle={isOfflineNoBot ? "Leave your details and we'll get back to you" : 'Share your details so we can follow up'}
            submitLabel={isOfflineNoBot ? 'Send' : 'Start chat'}
            requireContact={preChat.isBuiltIn}
            initial={preChat.initial}
            theme={theme}
            palette={palette}
            onSubmit={preChat.submit}
          />
        )}

        {ctx.isTyping && chatSettings?.typingIndicator !== false && (
          ctx.isAiTyping
            ? <AiOrb colors={gradientColors(theme)} color={theme.primaryColor ?? palette.accent} textColor={palette.textMuted} />
            : <TypingIndicator color={palette.accent} backgroundColor={palette.agentBubble} />
        )}

        {guided && (
          <GuidedChoices
            choices={guided.choices}
            disabled={!ctx.isConnected}
            theme={theme}
            palette={palette}
            onPick={(c) => ctx.sendMessage(c.label, undefined, { flowId: guided.flowId, choiceId: c.id })}
          />
        )}

        {attachmentError && (
          <View style={styles.errorBanner}>
            <Text style={styles.errorBannerText}>{attachmentError}</Text>
            <TouchableOpacity onPress={dismissAttachmentError} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Icon name="close" size={14} color="#b91c1c" />
            </TouchableOpacity>
          </View>
        )}

        <KerModal
          visible={showAttachChooser}
          title="Send attachment"
          onClose={() => setShowAttachChooser(false)}
          theme={theme}
          palette={palette}
        >
          <TouchableOpacity style={[styles.attachChoice, { borderColor: palette.border }]} onPress={() => pickAttachment('photo')}>
            <Text style={[styles.attachChoiceText, { color: palette.text, fontFamily: theme.fontFamily }]}>Photo</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.attachChoice, { borderColor: palette.border }]} onPress={() => pickAttachment('document')}>
            <Text style={[styles.attachChoiceText, { color: palette.text, fontFamily: theme.fontFamily }]}>Document</Text>
          </TouchableOpacity>
        </KerModal>

        {/* One-time, inline offer (never a modal): the customer wrote in another language than the team's. */}
        {!!ctx.langSuggestion && !ctx.replyLang && ctx.currentConversation?.status !== 'resolved' && (
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10, paddingHorizontal: 16, paddingVertical: 6 }}>
            <Text style={{ fontSize: 12, color: palette.textMuted, fontFamily: theme.fontFamily }}>
              Show replies in {ctx.langSuggestion.name}?
            </Text>
            <TouchableOpacity onPress={() => ctx.answerLangOffer(true)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={{ fontSize: 12, fontWeight: '600', color: palette.accent, fontFamily: theme.fontFamily }}>Yes</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => ctx.answerLangOffer(false)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={{ fontSize: 12, fontWeight: '600', color: palette.textMuted, fontFamily: theme.fontFamily }}>No</Text>
            </TouchableOpacity>
          </View>
        )}

        <InputBar
          value={text}
          onChangeText={handleChangeText}
          onSend={handleSend}
          onAttach={handleAttach}
          isUploading={isUploading}
          pendingAttachment={pendingAttachment}
          onRemoveAttachment={removeAttachment}
          theme={theme}
          disabled={!ctx.isConnected}
          placeholder={!ctx.isConnected ? 'Waiting for connection…' : undefined}
        />
        {/* Same credit the web widget shows; hidden only when the org is entitled
            to remove branding (resolved server-side into showBranding). */}
        {chatSettings?.showBranding !== false && (
          <TouchableOpacity onPress={() => Linking.openURL('https://kerabie.com/?utm_source=widget&utm_medium=powered_by')} style={styles.branding}>
            <Text style={[styles.brandingText, { color: palette.textSubtle }]}>
              Powered by <Text style={{ fontWeight: '600', color: palette.textMuted }}>Kerabie</Text>
            </Text>
          </TouchableOpacity>
        )}
      </View>
      </>
      )}

      <ImageViewerModal uri={viewingImageUri} onClose={() => setViewingImageUri(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  offlineBanner: { backgroundColor: '#d97706', paddingVertical: 6, paddingHorizontal: 12, alignItems: 'center' },
  offlineBannerText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  root: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  headerDot: { width: 9, height: 9, borderRadius: 5 },
  headerTitle: { fontSize: 16, fontWeight: '600' },
  headerSub: { fontSize: 12, marginTop: 1 },
  branding: { alignItems: 'center', paddingVertical: 6 },
  brandingText: { fontSize: 11 },
  attachChoice: { alignItems: 'center', paddingVertical: 12, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth },
  attachChoiceText: { fontSize: 14, fontWeight: '600' },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginHorizontal: 12,
    marginBottom: 6,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#fef2f2',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#fecaca',
  },
  errorBannerText: { flex: 1, fontSize: 12.5, color: '#b91c1c', lineHeight: 17 },
  errorBannerDismiss: { fontSize: 12, color: '#b91c1c', opacity: 0.7 },
  closeBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
});
