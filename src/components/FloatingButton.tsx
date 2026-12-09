import React from 'react';
import { Animated, Image, StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { useKerAbieContext } from '../provider/KerAbieContext';
import type { KerBubbleOffset } from '../types';
import { GradientLayer, gradientColors } from './GradientLayer';
import { DEFAULT_PRIMARY_COLOR, usePalette } from '../theme/palette';
import { useLauncherReveal } from '../hooks/useLauncherReveal';
import { Icon } from './Icon';
import { SdkErrorBoundary } from './SdkErrorBoundary';

interface Props {
  style?: ViewStyle;
  size?: number;
  badgeColor?: string;
}

/** The launcher button. A crash while drawing it is reported and the button is simply not shown, never the host app's crash. */
export function KerAbieFloatingButton(props: Props) {
  return <SdkErrorBoundary><FloatingButtonInner {...props} /></SdkErrorBoundary>;
}

function FloatingButtonInner({ style, size = 56, badgeColor = '#ef4444' }: Props) {
  const ctx = useKerAbieContext();
  const { config, toggle, unreadCount } = ctx;

  const reveal = useLauncherReveal(config.configReady);
  const onPrimary = usePalette(config.theme).onPrimary;

  // Nothing until the org's settings arrive; and if the org picked the search-bar launcher, <KerAbieSearchBar /> renders that.
  if (!config.configReady || config.launcherType === 'searchbar') return null;

  const posStyle = getPositionStyle(config.position, config.offset);
  // The web widget's launcher without its text is a circle, or square when the org chose square corners; this matches.
  const radius = config.theme.borderRadius === 'none' ? 0 : size / 2;

  return (
    <Animated.View style={[styles.wrapper, posStyle, style, reveal]} pointerEvents="box-none">
      <TouchableOpacity
        onPress={toggle}
        style={[
          styles.button,
          {
            width: size,
            height: size,
            borderRadius: radius,
            backgroundColor: config.theme.bubbleColor ?? config.theme.primaryColor ?? DEFAULT_PRIMARY_COLOR,
          },
        ]}
        activeOpacity={0.85}
      >
        {/* An explicit bubbleColor prop is a developer override — it wins over the org's gradient. */}
        <View style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]} pointerEvents="none">
          <GradientLayer colors={config.theme.bubbleColor ? null : gradientColors(config.theme)} />
        </View>
        {config.theme.bubbleIcon ? (
          <Image
            source={config.theme.bubbleIcon}
            style={{ width: config.theme.bubbleIconSize ?? 28, height: config.theme.bubbleIconSize ?? 28 }}
            resizeMode="contain"
          />
        ) : (
          <Icon name="chat" size={config.theme.bubbleIconSize ?? 26} color={onPrimary} />
        )}
      </TouchableOpacity>
      {unreadCount > 0 && (
        <View style={[styles.badge, { backgroundColor: badgeColor }]}>
          <Text style={styles.badgeText}>{unreadCount > 99 ? '99+' : String(unreadCount)}</Text>
        </View>
      )}
    </Animated.View>
  );
}

function getPositionStyle(position: string, offset: KerBubbleOffset = {}): ViewStyle {
  const base: ViewStyle = { position: 'absolute' };
  // offset.y: further from the top/bottom edge. offset.x: further from the left/right edge.
  // Positive always means "further from the near edge", regardless of which corner is active —
  // same contract as the web widget's --ker-offset-x/--ker-offset-y.
  const dx = offset.x ?? 0;
  const dy = offset.y ?? 0;
  switch (position) {
    case 'bottom-left': return { ...base, bottom: 24 + dy, left: 20 + dx };
    case 'top-right': return { ...base, top: 60 + dy, right: 20 + dx };
    case 'top-left': return { ...base, top: 60 + dy, left: 20 + dx };
    default: return { ...base, bottom: 24 + dy, right: 20 + dx };
  }
}

const styles = StyleSheet.create({
  wrapper: { alignItems: 'center' },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 8,
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '700' },
});
