// Supabase Edge Function: create-staff-account
// Securely provisions Doctor and ASHA Worker accounts by verified Administrators.
// Service-role key is kept strictly on the backend and NEVER sent to the client.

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

    // 1. Verify caller's JWT authentication token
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

    // 2. Authoritative check: verify caller is an Administrator in public.profiles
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

    // 3. Parse and validate input
    const body = await req.json();
    const {
      name,
      email,
      phone,
      role, // 'doctor' | 'asha'
      staffIdentifier,
      specialization,
      facilityId,
      assignedCatchment,
      assignedBlock,
      temporaryPassword,
    } = body;

    if (!name || !email || !role) {
      return new Response(
        JSON.stringify({ error: 'Full name, official email, and role are required.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!['doctor', 'asha'].includes(role)) {
      return new Response(
        JSON.stringify({ error: 'Invalid role. Only Doctors and ASHA workers can be provisioned.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const cleanEmail = email.trim().toLowerCase();
    const generatedStaffId = staffIdentifier || (role === 'doctor'
      ? `JA-DOC-${Math.floor(100000 + Math.random() * 900000)}`
      : `JA-ASHA-${Math.floor(100000 + Math.random() * 900000)}`);

    // 4. Create Supabase Auth user
    const initialPassword = temporaryPassword || `JanAarogya@${Math.floor(100000 + Math.random() * 900000)}`;
    const { data: createdAuth, error: createAuthError } = await adminClient.auth.admin.createUser({
      email: cleanEmail,
      password: initialPassword,
      email_confirm: true,
      user_metadata: {
        name,
        role,
        staffIdentifier: generatedStaffId,
      },
    });

    if (createAuthError) {
      if (createAuthError.message.includes('already exists') || createAuthError.message.includes('unique')) {
        return new Response(
          JSON.stringify({ error: 'An account with this email already exists.' }),
          { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({ error: `Could not create staff account: ${createAuthError.message}` }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const newUserId = createdAuth.user.id;

    // 5. Create public.profiles row
    const profileRow = {
      id: newUserId,
      role,
      name,
      email: cleanEmail,
      phone: phone || null,
      staff_identifier: generatedStaffId,
      specialization: specialization || null,
      facility_id: facilityId || null,
      assigned_catchment: assignedCatchment || null,
      assigned_block: assignedBlock || null,
      status: 'active',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const { error: insertProfileError } = await adminClient
      .from('profiles')
      .upsert(profileRow);

    if (insertProfileError) {
      // Safe cleanup if profile creation failed
      await adminClient.auth.admin.deleteUser(newUserId);
      return new Response(
        JSON.stringify({ error: 'Staff account could not be configured completely. Rollback executed.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 6. Append tamper-evident audit event
    const eventType = role === 'doctor' ? 'ADMIN_CREATED_DOCTOR' : 'ADMIN_CREATED_ASHA';
    await adminClient.from('audit_events').insert({
      id: `aud_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      actor_id: callerUser.id,
      actor_role: 'admin',
      event_type: eventType,
      entity_type: 'profiles',
      entity_id: newUserId,
      facility_id: facilityId || null,
      metadata: {
        staffIdentifier: generatedStaffId,
        name,
        role,
        email: cleanEmail,
        facilityId,
        assignedCatchment,
      },
      created_at: new Date().toISOString(),
    });

    // 7. Return safe non-sensitive response (permanent credentials are never returned)
    return new Response(
      JSON.stringify({
        success: true,
        message: `${role === 'doctor' ? 'Doctor' : 'ASHA Worker'} account provisioned successfully.`,
        profile: {
          id: newUserId,
          role,
          name,
          email: cleanEmail,
          phone,
          staffIdentifier: generatedStaffId,
          facilityId,
          assignedCatchment,
          status: 'active',
        },
      }),
      { status: 201, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: `Internal server error: ${String(err)}` }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
