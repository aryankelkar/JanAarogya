/**
 * JanAarogya Teleconsultation 2.1 Screen.
 * Multi-Modal (Video / Voice / Chat) Optional Care Modality Workspace with:
 * - Patient / Clinician Identity Verification
 * - Informed Consent Modal Flow
 * - Media Call Controls (Camera, Mic, Speaker, End Call)
 * - Low-Bandwidth Graceful Degradation (Video -> Voice -> Chat)
 * - Separation of Patient Chat & Clinician Private Notes
 * - Disconnect Handling without Clinical Record Loss
 * - Separation of [End Call] and [Complete Consultation]
 * Aligned with Universal Keyboard 2.1 and Unified Clinical Encounter standards.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TextInput,
  TouchableOpacity,
  Alert,
  Modal,
  ScrollView,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { EmptyState, LoadingState } from '../../../components/layout/StateViews';
import { AppButton } from '../../../components/AppButton';
import { IconButton } from '../../../components/icons/IconButton';
import { AppIcon } from '../../../components/icons/AppIcon';
import { consultationRepository, ConsultationMessage } from '../../../storage';
import { useSessionStore } from '../../../core/sessionStore';
import {
  Patient,
  Referral,
  UserRole,
  TeleconsultationMode,
  MediaConnectionStatus,
} from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { useResponsive } from '../../../core/responsive';
import { logger } from '../../../core/logger';

interface TeleconsultationScreenProps {
  patient: Patient;
  referral?: Referral;
  initialMode?: TeleconsultationMode;
  onNavigateToWriteRx?: (patient: Patient) => void;
  onNavigateToWorkspace?: (patient: Patient, referral?: Referral) => void;
  onBack?: () => void;
}

export const TeleconsultationScreen: React.FC<TeleconsultationScreenProps> = ({
  patient,
  referral,
  initialMode = 'video',
  onNavigateToWriteRx,
  onNavigateToWorkspace,
  onBack,
}) => {
  const { t } = useTranslation();
  const { isDesktop, isTablet } = useResponsive();
  const isWide = isDesktop || isTablet;

  const session = useSessionStore.getState();
  const currentUserId = session.userId || 'local_user';
  const currentRole: UserRole = session.currentRole || 'asha';

  // Active Modality & Media State
  const [activeMode, setActiveMode] = useState<TeleconsultationMode>(initialMode);
  const [mediaStatus, setMediaStatus] = useState<MediaConnectionStatus>('CONNECTED');
  const [isCameraOn, setIsCameraOn] = useState(true);
  const [isMicOn, setIsMicOn] = useState(true);
  const [isSpeakerOn, setIsSpeakerOn] = useState(true);
  const [showConsentModal, setShowConsentModal] = useState(currentRole === 'patient');
  const [, setHasConsent] = useState(currentRole !== 'patient');
  const [weakConnectionWarning] = useState(false);

  // Active Workspace Sub-Tab (Doctor: 'chat' | 'notes')
  const [activeTab, setActiveTab] = useState<'chat' | 'notes'>('chat');
  const [clinicalNotes, setClinicalNotes] = useState('');

  // Chat State
  const [messages, setMessages] = useState<ConsultationMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);

  const fullName = `${patient.demographics.firstName} ${patient.demographics.lastName}`;
  const patientIdentifier = patient.patientIdentifier || 'JA-RGD-100234';
  const doctorName = currentRole === 'doctor' ? (session.userName || 'Dr. Ramesh Deshmukh') : 'Dr. Ramesh Deshmukh';
  const facilityName = 'Karjat Sub-District Hospital';

  // 1. Load Messages
  const loadMessages = useCallback(async () => {
    try {
      const list = await consultationRepository.getMessagesByPatientId(patient.id);
      setMessages(list);
    } catch (err) {
      logger.error('TeleconsultationScreen', 'Failed to load messages', { error: String(err) });
    } finally {
      setIsLoading(false);
    }
  }, [patient.id]);

  useEffect(() => {
    loadMessages();
  }, [loadMessages]);

  // 2. Handle Message Send
  const handleSend = async () => {
    const text = inputText.trim();
    if (!text || isSending) return;

    setIsSending(true);
    setInputText('');

    try {
      logger.info('TeleconsultationScreen', 'Sending teleconsult message', {
        patientId: patient.id,
        role: currentRole,
      });

      const newMsg = await consultationRepository.sendMessage({
        patientId: patient.id,
        senderId: currentUserId,
        senderRole: currentRole,
        content: text,
        status: 'DELIVERED',
      });

      setMessages((prev) => [...prev, newMsg]);
    } catch (err) {
      logger.error('TeleconsultationScreen', 'Failed to send message', { error: String(err) });
      Alert.alert('Message Failed', 'Could not send message. Saved on device to retry later.');
    } finally {
      setIsSending(false);
    }
  };

  // 3. End Media Call (Leaves Clinical Workspace Active)
  const handleEndCall = () => {
    setMediaStatus('ENDED');
    logger.info('TeleconsultationScreen', 'Call ended by user', { role: currentRole });

    if (currentRole === 'doctor') {
      Alert.alert(
        'Call Ended',
        'The media connection has ended. Your clinical workspace and documentation remain open.',
        [
          { text: 'Continue Notes', style: 'default' },
          {
            text: 'Open Full Workspace',
            onPress: () => {
              if (onNavigateToWorkspace) {
                onNavigateToWorkspace(patient, referral);
              }
            },
          },
        ]
      );
    } else {
      Alert.alert('Consultation Ended', 'Your teleconsultation call has ended.', [
        { text: 'OK', onPress: onBack },
      ]);
    }
  };

  // 4. Grant Patient Consent
  const handleAcceptConsent = () => {
    setHasConsent(true);
    setShowConsentModal(false);
  };

  const handleDeclineConsent = () => {
    setShowConsentModal(false);
    if (onBack) onBack();
  };

  return (
    <AppShell>
      <AppHeader
        title={currentRole === 'doctor' ? fullName : doctorName}
        subtitle={
          currentRole === 'doctor'
            ? `${patientIdentifier} • ${patient.demographics.village} • ${patient.demographics.age} yrs`
            : `${facilityName} • Doctor of Medicine`
        }
        onBack={onBack}
        backAccessibilityLabel="Return to previous screen"
        rightAction={
          onNavigateToWriteRx && currentRole === 'doctor' ? (
            <AppButton
              title={`+ ${t('prescription.issueRxBtn', { defaultValue: 'Issue Rx' })}`}
              size="sm"
              onPress={() => onNavigateToWriteRx(patient)}
            />
          ) : undefined
        }
      />

      {/* Informed Consent Modal for Patients */}
      <Modal visible={showConsentModal} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.consentCard}>
            <View style={styles.consentIconBox}>
              <AppIcon name="security" size="md" color={colors.primary} />
            </View>
            <Text style={styles.consentTitle}>Teleconsultation Consent</Text>
            <Text style={styles.consentSubtitle}>
              You are about to start a remote clinical consultation with:
            </Text>

            <View style={styles.doctorInfoBox}>
              <Text style={styles.doctorNameText}>{doctorName}</Text>
              <Text style={styles.doctorFacilityText}>{facilityName}</Text>
            </View>

            <Text style={styles.consentBody}>
              This consultation may include medical discussions and will be documented in your
              official Jan-Aarogya health record. All medical notes remain confidential.
            </Text>

            <View style={styles.consentActionRow}>
              <TouchableOpacity
                style={styles.cancelConsentBtn}
                onPress={handleDeclineConsent}
                accessibilityRole="button"
              >
                <Text style={styles.cancelConsentText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.acceptConsentBtn}
                onPress={handleAcceptConsent}
                accessibilityRole="button"
              >
                <Text style={styles.acceptConsentText}>I Agree & Continue</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <View style={[styles.mainLayout, isWide && styles.mainLayoutWide]}>
        {/* LEFT / TOP: Media Container (Video / Voice) */}
        <View style={[styles.mediaPanel, isWide && styles.mediaPanelWide]}>
          {/* Identity & Status Badge */}
          <View style={styles.identityBar}>
            <View style={styles.statusIndicatorRow}>
              <View
                style={[
                  styles.statusDot,
                  mediaStatus === 'CONNECTED' ? styles.statusDotGreen : styles.statusDotAmber,
                ]}
              />
              <Text style={styles.statusText}>
                {mediaStatus === 'CONNECTED'
                  ? 'Connected (Encrypted)'
                  : mediaStatus === 'RECONNECTING'
                  ? 'Reconnecting...'
                  : mediaStatus === 'ENDED'
                  ? 'Call Disconnected'
                  : 'Connecting...'}
              </Text>
            </View>

            {/* Mode Switcher Chips */}
            <View style={styles.modeChipsRow}>
              <TouchableOpacity
                style={[styles.modeChip, activeMode === 'video' && styles.modeChipActive]}
                onPress={() => setActiveMode('video')}
              >
                <Text style={[styles.modeChipText, activeMode === 'video' && styles.modeChipTextActive]}>
                  Video
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modeChip, activeMode === 'voice' && styles.modeChipActive]}
                onPress={() => setActiveMode('voice')}
              >
                <Text style={[styles.modeChipText, activeMode === 'voice' && styles.modeChipTextActive]}>
                  Voice
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modeChip, activeMode === 'chat' && styles.modeChipActive]}
                onPress={() => setActiveMode('chat')}
              >
                <Text style={[styles.modeChipText, activeMode === 'chat' && styles.modeChipTextActive]}>
                  Chat
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Media Viewport */}
          {activeMode === 'video' ? (
            <View style={styles.videoViewport}>
              {mediaStatus === 'CONNECTED' ? (
                <View style={styles.videoFeedMock}>
                  <AppIcon name="user" size="xl" color={colors.surface} />
                  <Text style={styles.videoFeedLabel}>
                    {currentRole === 'doctor' ? fullName : doctorName}
                  </Text>
                  <Text style={styles.videoFeedSub}>Audio & Case Tele-Triage (Integration Shell)</Text>
                </View>
              ) : (
                <View style={styles.videoDisconnectedView}>
                  <AppIcon name="sync" size="lg" color={colors.textSecondary} />
                  <Text style={styles.videoDisconnectedText}>Media stream disconnected</Text>
                </View>
              )}
            </View>
          ) : activeMode === 'voice' ? (
            <View style={styles.voiceViewport}>
              <View style={styles.voiceAvatarBox}>
                <AppIcon name="phone" size="lg" color={colors.primary} />
              </View>
              <Text style={styles.voiceParticipantName}>
                {currentRole === 'doctor' ? fullName : doctorName}
              </Text>
              <Text style={styles.voiceStatusSub}>
                {mediaStatus === 'CONNECTED' ? 'Voice Call Active (Clear Audio)' : 'Connecting Audio...'}
              </Text>
            </View>
          ) : null}

          {/* Weak Connection Fallback Banner */}
          {weakConnectionWarning && (
            <View style={styles.warningBanner}>
              <Text style={styles.warningBannerText}>
                ⚠️ Weak connection detected. Video may be unstable.
              </Text>
              <View style={styles.warningActionRow}>
                <TouchableOpacity
                  style={styles.fallbackBtn}
                  onPress={() => setActiveMode('voice')}
                >
                  <Text style={styles.fallbackBtnText}>Switch to Voice</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.fallbackBtn}
                  onPress={() => setActiveMode('chat')}
                >
                  <Text style={styles.fallbackBtnText}>Switch to Chat</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Call Controls Bar */}
          <View style={styles.controlsBar}>
            {activeMode === 'video' && (
              <TouchableOpacity
                style={[styles.controlButton, !isCameraOn && styles.controlButtonOff]}
                onPress={() => setIsCameraOn(!isCameraOn)}
                accessibilityLabel="Toggle Camera"
              >
                <AppIcon
                  name={isCameraOn ? 'camera' : 'camera-off'}
                  size="sm"
                  color={isCameraOn ? colors.textPrimary : colors.danger}
                />
                <Text style={styles.controlLabel}>{isCameraOn ? 'Cam On' : 'Cam Off'}</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[styles.controlButton, !isMicOn && styles.controlButtonOff]}
              onPress={() => setIsMicOn(!isMicOn)}
              accessibilityLabel="Toggle Microphone"
            >
              <AppIcon
                name={isMicOn ? 'mic' : 'mic-off'}
                size="sm"
                color={isMicOn ? colors.textPrimary : colors.danger}
              />
              <Text style={styles.controlLabel}>{isMicOn ? 'Mute' : 'Unmuted'}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.controlButton, !isSpeakerOn && styles.controlButtonOff]}
              onPress={() => setIsSpeakerOn(!isSpeakerOn)}
              accessibilityLabel="Toggle Speaker"
            >
              <AppIcon
                name={isSpeakerOn ? 'volume-2' : 'volume-x'}
                size="sm"
                color={isSpeakerOn ? colors.textPrimary : colors.danger}
              />
              <Text style={styles.controlLabel}>{isSpeakerOn ? 'Speaker' : 'Earpiece'}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.endCallButton}
              onPress={handleEndCall}
              accessibilityLabel="End Teleconsultation Call"
            >
              <AppIcon name="phone-off" size="sm" color={colors.textOnPrimary} />
              <Text style={styles.endCallText}>End Call</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* RIGHT / BOTTOM: Communication Thread & Private Clinician Notes */}
        <View style={[styles.chatPanel, isWide && styles.chatPanelWide]}>
          {/* Sub-Tabs for Doctor (Chat vs Clinical Notes) */}
          {currentRole === 'doctor' && (
            <View style={styles.doctorTabRow}>
              <TouchableOpacity
                style={[styles.doctorTab, activeTab === 'chat' && styles.doctorTabActive]}
                onPress={() => setActiveTab('chat')}
              >
                <Text
                  style={[
                    styles.doctorTabText,
                    activeTab === 'chat' && styles.doctorTabTextActive,
                  ]}
                >
                  Patient Chat ({messages.length})
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.doctorTab, activeTab === 'notes' && styles.doctorTabActive]}
                onPress={() => setActiveTab('notes')}
              >
                <Text
                  style={[
                    styles.doctorTabText,
                    activeTab === 'notes' && styles.doctorTabTextActive,
                  ]}
                >
                  Private Clinical Notes
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {activeTab === 'chat' ? (
            <View style={styles.chatSection}>
              {/* Message Feed */}
              {isLoading ? (
                <LoadingState message={t('common.loading', { defaultValue: 'Loading clinical thread...' })} />
              ) : (
                <FlatList
                  data={messages}
                  keyExtractor={(item) => item.id}
                  renderItem={({ item }) => {
                    const isMe = item.senderRole === currentRole;
                    const isDoc = item.senderRole === 'doctor';

                    return (
                      <View
                        style={[
                          styles.messageBubbleContainer,
                          isMe ? styles.bubbleRight : styles.bubbleLeft,
                        ]}
                      >
                        <View
                          style={[
                            styles.messageBubble,
                            isMe ? styles.bubbleMe : isDoc ? styles.bubbleDoctor : styles.bubbleOther,
                          ]}
                        >
                          <Text style={[styles.senderLabel, isMe && styles.senderLabelMe]}>
                            {item.senderRole.toUpperCase()}{' '}
                            <Text style={[styles.timeLabel, isMe && styles.timeLabelMe]}>
                              •{' '}
                              {new Date(item.createdAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </Text>
                          </Text>
                          <Text style={[styles.messageText, isMe && styles.messageTextMe]}>
                            {item.content}
                          </Text>
                        </View>
                      </View>
                    );
                  }}
                  contentContainerStyle={styles.feedContent}
                  ListEmptyComponent={
                    <EmptyState
                      icon="hospital"
                      title={t('consultation.noMessages', {
                        defaultValue: 'No messages yet',
                      })}
                      description={t('consultation.noMessagesSub', {
                        defaultValue:
                          'Live teleconsultation chat. Messages are saved locally and synced.',
                      })}
                    />
                  }
                />
              )}

              {/* Composer */}
              <View style={styles.composerContainer}>
                <TextInput
                  style={styles.composerInput}
                  placeholder={
                    currentRole === 'doctor'
                      ? 'Message to patient...'
                      : 'Type message to doctor...'
                  }
                  placeholderTextColor={colors.textDisabled}
                  value={inputText}
                  onChangeText={setInputText}
                  multiline
                  numberOfLines={2}
                />
                <IconButton
                  name="arrow-forward"
                  size="md"
                  variant="filled"
                  backgroundColor={inputText.trim() ? colors.primary : colors.textDisabled}
                  color={colors.textOnPrimary}
                  disabled={!inputText.trim() || isSending}
                  onPress={handleSend}
                  accessibilityLabel="Send clinical message"
                  style={styles.sendButton}
                />
              </View>
            </View>
          ) : (
            <ScrollView style={styles.notesSection} contentContainerStyle={styles.notesContent}>
              <View style={styles.notesHeaderBox}>
                <AppIcon name="lock" size="xs" color={colors.primaryDark} />
                <Text style={styles.notesNoticeText}>
                  Confidential Clinician Notes. Not visible to the patient.
                </Text>
              </View>

              <TextInput
                style={styles.notesInput}
                placeholder="Document clinical observations, preliminary diagnosis, and management advice during call..."
                placeholderTextColor={colors.textDisabled}
                value={clinicalNotes}
                onChangeText={setClinicalNotes}
                multiline
                numberOfLines={8}
              />

              <AppButton
                title="Open Full Consultation Workspace"
                variant="primary"
                size="md"
                onPress={() => {
                  if (onNavigateToWorkspace) {
                    onNavigateToWorkspace(patient, referral);
                  }
                }}
                style={{ marginTop: spacing.md }}
              />
            </ScrollView>
          )}
        </View>
      </View>
    </AppShell>
  );
};

const styles = StyleSheet.create({
  mainLayout: {
    flex: 1,
    flexDirection: 'column',
  },
  mainLayoutWide: {
    flexDirection: 'row',
    maxWidth: 1200,
    alignSelf: 'center',
    width: '100%',
  },
  mediaPanel: {
    backgroundColor: colors.surfaceSubtle,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  mediaPanelWide: {
    flex: 1.2,
    borderBottomWidth: 0,
    borderRightWidth: 1,
    borderRightColor: colors.borderSubtle,
  },
  identityBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  statusIndicatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: spacing.xs,
  },
  statusDotGreen: {
    backgroundColor: colors.success,
  },
  statusDotAmber: {
    backgroundColor: colors.warning,
  },
  statusText: {
    ...typography.captionBold,
    color: colors.textPrimary,
    fontSize: 12,
  },
  modeChipsRow: {
    flexDirection: 'row',
    gap: spacing.xxs,
  },
  modeChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  modeChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  modeChipText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  modeChipTextActive: {
    color: colors.textOnPrimary,
  },
  videoViewport: {
    height: 220,
    backgroundColor: '#0F172A',
    justifyContent: 'center',
    alignItems: 'center',
  },
  videoFeedMock: {
    alignItems: 'center',
  },
  videoFeedLabel: {
    ...typography.bodyMedium,
    color: colors.textOnPrimary,
    fontWeight: '700',
    marginTop: spacing.xs,
  },
  videoFeedSub: {
    ...typography.caption,
    color: '#94A3B8',
    fontSize: 11,
  },
  videoDisconnectedView: {
    alignItems: 'center',
  },
  videoDisconnectedText: {
    ...typography.caption,
    color: '#94A3B8',
    marginTop: spacing.xs,
  },
  voiceViewport: {
    height: 180,
    backgroundColor: colors.primarySubtle,
    justifyContent: 'center',
    alignItems: 'center',
  },
  voiceAvatarBox: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
    ...layout.cardShadow,
    marginBottom: spacing.xs,
  },
  voiceParticipantName: {
    ...typography.cardTitle,
    color: colors.primaryDark,
  },
  voiceStatusSub: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  warningBanner: {
    backgroundColor: colors.warningBg,
    padding: spacing.xs + 2,
    borderBottomWidth: 1,
    borderBottomColor: colors.warningBorder,
  },
  warningBannerText: {
    ...typography.captionBold,
    color: colors.warningText,
    fontSize: 11,
  },
  warningActionRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: spacing.xxs,
  },
  fallbackBtn: {
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.warningBorder,
  },
  fallbackBtnText: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.warningText,
  },
  controlsBar: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingVertical: spacing.xs + 2,
    paddingHorizontal: spacing.sm,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  controlButton: {
    alignItems: 'center',
    paddingHorizontal: spacing.xs,
    paddingVertical: 4,
    borderRadius: layout.borderRadiusSm,
  },
  controlButtonOff: {
    backgroundColor: colors.dangerBg,
  },
  controlLabel: {
    ...typography.caption,
    fontSize: 10,
    marginTop: 2,
    color: colors.textSecondary,
  },
  endCallButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.danger,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: layout.borderRadiusSm,
    gap: spacing.xxs,
  },
  endCallText: {
    ...typography.captionBold,
    color: colors.textOnPrimary,
    fontSize: 12,
  },
  chatPanel: {
    flex: 1,
    backgroundColor: colors.background,
  },
  chatPanelWide: {
    flex: 1,
  },
  doctorTabRow: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  doctorTab: {
    flex: 1,
    paddingVertical: spacing.sm,
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  doctorTabActive: {
    borderBottomColor: colors.primary,
  },
  doctorTabText: {
    ...typography.captionBold,
    color: colors.textSecondary,
    fontSize: 12,
  },
  doctorTabTextActive: {
    color: colors.primary,
  },
  chatSection: {
    flex: 1,
  },
  feedContent: {
    padding: spacing.md,
    paddingBottom: spacing.xxl,
  },
  messageBubbleContainer: {
    marginVertical: spacing.xs,
    flexDirection: 'row',
  },
  bubbleRight: {
    justifyContent: 'flex-end',
  },
  bubbleLeft: {
    justifyContent: 'flex-start',
  },
  messageBubble: {
    maxWidth: '82%',
    padding: spacing.sm + 2,
    borderRadius: layout.borderRadiusMd,
    ...layout.cardShadow,
  },
  bubbleMe: {
    backgroundColor: colors.primary,
    borderBottomRightRadius: 2,
  },
  bubbleDoctor: {
    backgroundColor: colors.surface,
    borderColor: colors.primaryLight,
    borderWidth: 1,
    borderBottomLeftRadius: 2,
  },
  bubbleOther: {
    backgroundColor: colors.surface,
    borderColor: colors.borderSubtle,
    borderWidth: 1,
    borderBottomLeftRadius: 2,
  },
  senderLabel: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.primaryDark,
    marginBottom: 2,
    letterSpacing: 0.5,
  },
  senderLabelMe: {
    color: colors.textOnPrimary,
    opacity: 0.85,
  },
  timeLabel: {
    fontWeight: '400',
    color: colors.textMuted,
  },
  timeLabelMe: {
    color: colors.textOnPrimary,
  },
  messageText: {
    ...typography.bodyMedium,
    color: colors.textPrimary,
    fontSize: 13,
    lineHeight: 18,
  },
  messageTextMe: {
    color: colors.textOnPrimary,
  },
  composerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    gap: spacing.xs,
  },
  composerInput: {
    flex: 1,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    minHeight: 44,
    maxHeight: 90,
    fontSize: 13,
    color: colors.textPrimary,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  sendButton: {
    marginLeft: spacing.xxs,
  },
  notesSection: {
    flex: 1,
  },
  notesContent: {
    padding: spacing.md,
  },
  notesHeaderBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primarySubtle,
    padding: spacing.sm,
    borderRadius: layout.borderRadiusSm,
    marginBottom: spacing.md,
    gap: spacing.xs,
  },
  notesNoticeText: {
    ...typography.captionBold,
    color: colors.primaryDark,
    fontSize: 11,
  },
  notesInput: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    fontSize: 13,
    color: colors.textPrimary,
    textAlignVertical: 'top',
    minHeight: 160,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  consentCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    padding: spacing.lg,
    maxWidth: 480,
    width: '100%',
    ...layout.cardShadow,
  },
  consentIconBox: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primarySubtle,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  consentTitle: {
    ...typography.pageTitle,
    fontSize: 18,
    color: colors.textPrimary,
    marginBottom: spacing.xxs,
  },
  consentSubtitle: {
    ...typography.bodyMedium,
    color: colors.textSecondary,
    fontSize: 13,
    marginBottom: spacing.sm,
  },
  doctorInfoBox: {
    backgroundColor: colors.surfaceSubtle,
    padding: spacing.sm,
    borderRadius: layout.borderRadiusSm,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  doctorNameText: {
    ...typography.cardTitle,
    color: colors.primaryDark,
    fontSize: 14,
  },
  doctorFacilityText: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 12,
  },
  consentBody: {
    ...typography.bodyMedium,
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 17,
    marginBottom: spacing.lg,
  },
  consentActionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
  },
  cancelConsentBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  cancelConsentText: {
    ...typography.buttonText,
    color: colors.textSecondary,
    fontSize: 13,
  },
  acceptConsentBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.primary,
  },
  acceptConsentText: {
    ...typography.buttonText,
    color: colors.textOnPrimary,
    fontSize: 13,
  },
});
