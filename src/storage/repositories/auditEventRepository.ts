/**
 * Repository for Lightweight Clinical and System Audit Events.
 * Provides tamper-evident traceability for significant clinical actions.
 * Aligned with Architecture.md §4, §10 and PRD.md.
 */

import { getDatabase } from '../database';
import { AuditEvent, UserRole } from '../../types/domain';

interface AuditEventRow {
  id: string;
  actor_id: string;
  actor_role: UserRole;
  event_type: string;
  entity_type: string;
  entity_id: string;
  facility_id: string | null;
  metadata_json: string;
  created_at: string;
}

function mapRowToAuditEvent(row: AuditEventRow): AuditEvent {
  let metadata: Record<string, any> = {};
  try {
    metadata = JSON.parse(row.metadata_json);
  } catch {
    metadata = {};
  }

  return {
    id: row.id,
    actorId: row.actor_id,
    actorRole: row.actor_role,
    eventType: row.event_type,
    entityType: row.entity_type,
    entityId: row.entity_id,
    facilityId: row.facility_id ?? undefined,
    metadata,
    createdAt: row.created_at,
  };
}

export const auditEventRepository = {
  /**
   * Log a new clinical or system audit event.
   */
  async logEvent(data: {
    actorId: string;
    actorRole: UserRole;
    eventType: string;
    entityType: string;
    entityId: string;
    facilityId?: string;
    metadata?: Record<string, any>;
  }, txDb?: any): Promise<AuditEvent> {
    const db = txDb || (await getDatabase());
    const id = `aud_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();
    const metadataJson = JSON.stringify(data.metadata || {});

    const record: AuditEvent = {
      id,
      actorId: data.actorId,
      actorRole: data.actorRole,
      eventType: data.eventType,
      entityType: data.entityType,
      entityId: data.entityId,
      facilityId: data.facilityId,
      metadata: data.metadata,
      createdAt: now,
    };

    await db.runAsync(
      `INSERT INTO audit_events (id, actor_id, actor_role, event_type, entity_type, entity_id, facility_id, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      id,
      data.actorId,
      data.actorRole,
      data.eventType,
      data.entityType,
      data.entityId,
      data.facilityId ?? null,
      metadataJson,
      now
    );

    return record;
  },

  /**
   * Retrieve audit events for a specific entity.
   */
  async getEventsByEntity(entityType: string, entityId: string): Promise<AuditEvent[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<AuditEventRow>(
      `SELECT * FROM audit_events WHERE entity_type = ? AND entity_id = ? ORDER BY created_at DESC;`,
      entityType,
      entityId
    );
    return rows.map(mapRowToAuditEvent);
  },

  /**
   * Retrieve all recent audit events with optional limit.
   */
  async getAllEvents(limit: number = 100): Promise<AuditEvent[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<AuditEventRow>(
      `SELECT * FROM audit_events ORDER BY created_at DESC LIMIT ?;`,
      limit
    );
    return rows.map(mapRowToAuditEvent);
  },

  /**
   * Retrieve audit events performed by a specific actor.
   */
  async getEventsByActor(actorId: string): Promise<AuditEvent[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<AuditEventRow>(
      `SELECT * FROM audit_events WHERE actor_id = ? ORDER BY created_at DESC;`,
      actorId
    );
    return rows.map(mapRowToAuditEvent);
  },

  /**
   * Retrieve audit events filtered by specific event type.
   */
  async getEventsByType(eventType: string): Promise<AuditEvent[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<AuditEventRow>(
      `SELECT * FROM audit_events WHERE event_type = ? ORDER BY created_at DESC;`,
      eventType
    );
    return rows.map(mapRowToAuditEvent);
  },
};
