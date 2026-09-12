/**
 * Repository for Actionable Notifications and Follow-up Reminders.
 * Aligned with Architecture.md §4, §10 and PRD.md.
 */

import { getDatabase } from '../database';
import { NotificationReminder } from '../../types/domain';

interface NotificationRow {
  id: string;
  recipient_id: string;
  patient_id: string | null;
  type: 'appointment_reminder' | 'followup_due' | 'referral_update' | 'care_gap_alert' | 'sync_alert';
  title: string;
  body: string;
  status: 'unread' | 'read' | 'dismissed';
  scheduled_for: string;
  created_at: string;
}

function mapRowToNotification(row: NotificationRow): NotificationReminder {
  return {
    id: row.id,
    recipientId: row.recipient_id,
    patientId: row.patient_id ?? undefined,
    type: row.type,
    title: row.title,
    body: row.body,
    status: row.status,
    scheduledFor: row.scheduled_for,
    createdAt: row.created_at,
  };
}

export const notificationReminderRepository = {
  /**
   * Create a new reminder or alert.
   * Supports deterministic idempotent ID for derived workflow state.
   */
  async create(data: {
    id?: string;
    recipientId: string;
    patientId?: string;
    type: 'appointment_reminder' | 'followup_due' | 'referral_update' | 'care_gap_alert' | 'sync_alert';
    title: string;
    body: string;
    scheduledFor?: string;
  }): Promise<NotificationReminder> {
    const db = await getDatabase();
    const id = data.id || `notif_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();
    const scheduledFor = data.scheduledFor || now;

    const record: NotificationReminder = {
      id,
      recipientId: data.recipientId,
      patientId: data.patientId,
      type: data.type,
      title: data.title,
      body: data.body,
      status: 'unread',
      scheduledFor,
      createdAt: now,
    };

    await db.runAsync(
      `INSERT OR IGNORE INTO notifications_reminders (id, recipient_id, patient_id, type, title, body, status, scheduled_for, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'unread', ?, ?);`,
      id,
      data.recipientId,
      data.patientId ?? null,
      data.type,
      data.title,
      data.body,
      scheduledFor,
      now
    );

    return record;
  },

  /**
   * Retrieve active/unread notifications for a given recipient.
   */
  async getByRecipient(recipientId: string): Promise<NotificationReminder[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<NotificationRow>(
      `SELECT * FROM notifications_reminders WHERE recipient_id = ? AND status != 'dismissed' ORDER BY scheduled_for DESC;`,
      recipientId
    );
    return rows.map(mapRowToNotification);
  },

  /**
   * Mark a notification as read.
   */
  async markAsRead(id: string): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(
      `UPDATE notifications_reminders SET status = 'read' WHERE id = ?;`,
      id
    );
  },
};
