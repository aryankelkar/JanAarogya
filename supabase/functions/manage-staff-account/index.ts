// Supabase Edge Function: manage-staff-account
// Handles privileged staff lifecycle operations: status change, facility reassignment, catchment updates.

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

    // 1. Verify caller session
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: 'Missing authorization header.' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const callerClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: { user: callerUser }, error: userError } = await callerClient.auth.getUser();
    if (userError || !callerUser) {
      return new Response(
        JSON.stringify({ error: 'Invalid or expired session. Please sign in again.' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 2. Authoritative check: verify caller is admin
    const adminClient = createClient(supabaseUrl, supabaseServiceKey);
    const { data: callerProfile, error: profileCheckError } = await adminClient
      .from('profiles')
      .select('role')
      .eq('id', callerUser.id)
      .single();

    if (profileCheckError || !callerProfile || callerProfile.role !== 'admin') {
      return new Response(
        JSON.stringify({ error: "You don't have permission to perform this action." }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const body = await req.json();
    const { targetUserId, action, payload } = body;

    if (!targetUserId || !action) {
      return new Response(
        JSON.stringify({ error: 'Target user ID and action are required.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Load target profile
    const { data: targetProfile, error: targetError } = await adminClient
      .from('profiles')
      .select('*')
      .eq('id', targetUserId)
      .single();

    if (targetError || !targetProfile) {
      return new Response(
        JSON.stringify({ error: 'Target staff account not found.' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const now = new Date().toISOString();
    let auditEventType = 'ADMIN_UPDATED_STAFF';
    const updates: Record<string, any> = { updated_at: now };

    if (action === 'set_status') {
      const { status } = payload;
      if (!['active', 'suspended', 'deactivated'].includes(status)) {
        return new Response(
          JSON.stringify({ error: 'Invalid status value.' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      updates.status = status;
      auditEventType = status === 'deactivated' ? 'ADMIN_DEACTIVATED_ACCOUNT' : 'ADMIN_UPDATED_STAFF_STATUS';

      // If deactivated or suspended, revoke auth refresh tokens
      if (status !== 'active') {
        try {
          await adminClient.auth.admin.signOut(targetUserId);
        } catch {
          // ignore signout errors
        }
      }
    } else if (action === 'assign_facility') {
      const { facilityId } = payload;
      updates.facility_id = facilityId || null;
      auditEventType = 'ADMIN_ASSIGNED_FACILITY';
    } else if (action === 'assign_catchment') {
      const { assignedCatchment, assignedBlock } = payload;
      updates.assigned_catchment = assignedCatchment || null;
      if (assignedBlock) updates.assigned_block = assignedBlock;
      auditEventType = 'ADMIN_ASSIGNED_CATCHMENT';
    } else {
      return new Response(
        JSON.stringify({ error: `Unknown action: ${action}` }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Apply update to public.profiles
    const { data: updatedProfile, error: updateError } = await adminClient
      .from('profiles')
      .update(updates)
      .eq('id', targetUserId)
      .select()
      .single();

    if (updateError) {
      return new Response(
        JSON.stringify({ error: `Failed to update staff record: ${updateError.message}` }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Log Audit Event
    await adminClient.from('audit_events').insert({
      id: `aud_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      actor_id: callerUser.id,
      actor_role: 'admin',
      event_type: auditEventType,
      entity_type: 'profiles',
      entity_id: targetUserId,
      facility_id: updatedProfile.facility_id || null,
      metadata: {
        action,
        previousState: {
          status: targetProfile.status,
          facilityId: targetProfile.facility_id,
          assignedCatchment: targetProfile.assigned_catchment,
        },
        newState: updates,
      },
      created_at: now,
    });

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Staff account updated successfully.',
        profile: updatedProfile,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: `Internal server error: ${String(err)}` }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
