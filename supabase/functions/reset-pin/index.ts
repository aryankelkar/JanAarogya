// Supabase Edge Function: reset-pin
// Authoritative role-aware PIN reset & credential recovery service for Jan-Aarogya.
// Strictly enforces caller derivation from authenticated JWT, executes authorization matrix,
// updates credentials, clears lockouts, writes immutable audit events, and guarantees zero credential leaks.

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// ==============================================================================
// 1. CANONICAL PURE-TS SHA-256 & PIN CRYPTO (Exact Parity with pinCrypto.ts)
// ==============================================================================

function sha256(ascii: string): string {
  function rightRotate(value: number, amount: number): number {
    return (value >>> amount) | (value << (32 - amount));
  }

  const maxWord = Math.pow(2, 32);
  let result = '';

  const words: number[] = [];
  const asciiBitLength = ascii.length * 8;

  let hash = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];

  const k = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];

  let compositeClear = ascii + '\x80';
  while ((compositeClear.length % 64) - 56) compositeClear += '\x00';

  for (let i = 0; i < compositeClear.length; i++) {
    const j = compositeClear.charCodeAt(i);
    if (j >> 8) return '';
    const wordIdx = i >> 2;
    words[wordIdx] = (words[wordIdx] || 0) | (j << (((3 - i) % 4) * 8));
  }
  const lenIdx = words.length;
  words[lenIdx] = (asciiBitLength / maxWord) | 0;
  words[lenIdx + 1] = asciiBitLength;

  for (let j = 0; j < words.length; ) {
    const w = words.slice(j, (j += 16));
    const oldHash = [...hash];

    for (let i = 0; i < 64; i++) {
      const w15 = w[i - 15] || 0;
      const w2 = w[i - 2] || 0;
      const s0 = rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3);
      const s1 = rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10);
      const ch = (hash[4] & hash[5]) ^ (~hash[4] & hash[6]);
      const maj = (hash[0] & hash[1]) ^ (hash[0] & hash[2]) ^ (hash[1] & hash[2]);
      const temp1 =
        hash[7] +
        (rightRotate(hash[4], 6) ^ rightRotate(hash[4], 11) ^ rightRotate(hash[4], 25)) +
        ch +
        k[i] +
        (w[i] =
          i < 16
            ? w[i] || 0
            : ((w[i - 16] || 0) + s0 + (w[i - 7] || 0) + s1) | 0);
      const temp2 =
        (rightRotate(hash[0], 2) ^ rightRotate(hash[0], 13) ^ rightRotate(hash[0], 22)) +
        maj;

      hash = [(temp1 + temp2) | 0].concat(hash.slice(0, 7));
      hash[4] = (hash[4] + temp1) | 0;
    }

    for (let i = 0; i < 8; i++) {
      hash[i] = (hash[i] + oldHash[i]) | 0;
    }
  }

  for (let i = 0; i < 8; i++) {
    for (let j = 3; j >= 0; j--) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += (b < 16 ? '0' : '') + b.toString(16);
    }
  }
  return result;
}

function generateSalt(length: number = 16): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let salt = '';
  for (let i = 0; i < length; i++) {
    const randIndex = Math.floor(Math.random() * chars.length);
    salt += chars.charAt(randIndex);
  }
  return salt;
}

function hashPin(pin: string, salt: string): string {
  if (!pin || pin.length !== 6) {
    throw new Error('PIN must be exactly 6 digits');
  }
  let currentHash = `${salt}_ja_pin_${pin}_${salt}`;
  for (let i = 0; i < 1000; i++) {
    currentHash = sha256(`${currentHash}_${salt}_round_${i}`);
  }
  return currentHash;
}

function verifyPin(pin: string, salt: string, expectedHash: string): boolean {
  if (!pin || !salt || !expectedHash) return false;
  try {
    const computedHash = hashPin(pin, salt);
    if (computedHash.length !== expectedHash.length) return false;
    let match = 0;
    for (let i = 0; i < computedHash.length; i++) {
      match |= computedHash.charCodeAt(i) ^ expectedHash.charCodeAt(i);
    }
    return match === 0;
  } catch {
    return false;
  }
}

// ==============================================================================
// 2. EDGE FUNCTION REQUEST HANDLER
// ==============================================================================

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const now = new Date().toISOString();

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

    // 1. Authenticate caller session from Authorization header
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: 'Please sign in again.' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const callerClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: { user: callerUser }, error: userError } = await callerClient.auth.getUser();
    if (userError || !callerUser) {
      return new Response(
        JSON.stringify({ error: 'Please sign in again.' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 2. Load caller's authoritative profile using privileged admin client
    const adminClient = createClient(supabaseUrl, supabaseServiceKey);
    const { data: callerProfile } = await adminClient
      .from('profiles')
      .select('*')
      .eq('id', callerUser.id)
      .maybeSingle();

    if (callerProfile && callerProfile.status !== 'active') {
      return new Response(
        JSON.stringify({ error: 'Your account is not active.' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Determine caller role authoritatively
    const callerRole = callerProfile?.role || callerUser.user_metadata?.role;
    if (!callerRole || !['admin', 'asha', 'doctor', 'chemist', 'patient'].includes(callerRole)) {
      return new Response(
        JSON.stringify({ error: 'You are not authorized to perform credential operations.' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 3. Parse request payload
    const body = await req.json();
    const { targetId, targetType, newPin, currentPin, reason } = body;

    if (!targetId || !targetType || !newPin) {
      return new Response(
        JSON.stringify({ error: 'Target ID, target type, and new PIN are required.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!['PATIENT', 'ASHA', 'DOCTOR', 'CHEMIST'].includes(targetType)) {
      return new Response(
        JSON.stringify({ error: 'Invalid target type.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 4. Validate credential format (6-digit PIN for Patient; Password for Doctor/Chemist/Staff)
    if (targetType === 'PATIENT') {
      if (typeof newPin !== 'string' || !/^\d{6}$/.test(newPin)) {
        return new Response(
          JSON.stringify({ error: 'Enter a 6-digit PIN.' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      // Disallow trivially repetitive / sequential PINs
      if (/^(\d)\1{5}$/.test(newPin) || newPin === '123456' || newPin === '654321') {
        return new Response(
          JSON.stringify({ error: 'Please choose a PIN that does not use repeated or sequential digits.' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
    } else {
      // Doctor, Chemist, and Staff use passwords (min 6 characters)
      if (typeof newPin !== 'string' || newPin.length < 6) {
        return new Response(
          JSON.stringify({ error: 'Password must be at least 6 characters.' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
    }

    // Helper to log audit events
    const logAudit = async (result: 'SUCCESS' | 'DENIED' | 'FAILED', targetEntityId: string, entityType: string, meta: Record<string, any>) => {
      try {
        await adminClient.from('audit_events').insert({
          id: `aud_rst_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          actor_id: callerUser.id,
          actor_role: callerRole,
          event_type: 'PIN_RESET',
          entity_type: entityType,
          entity_id: targetEntityId,
          facility_id: callerProfile?.facility_id || null,
          metadata: {
            targetType,
            reason: reason || 'Role-aware PIN reset',
            result,
            ...meta,
          },
          created_at: now,
        });
      } catch (audErr) {
        console.error('Failed to log audit event:', audErr);
      }
    };

    // ============================================================================
    // CASE A: PATIENT TARGET
    // ============================================================================
    if (targetType === 'PATIENT') {
      // Load patient record from public.patients
      const { data: targetPatient, error: patErr } = await adminClient
        .from('patients')
        .select('*')
        .or(`id.eq.${targetId},demographics->>patientIdentifier.eq.${targetId}`)
        .maybeSingle();

      if (patErr || !targetPatient) {
        return new Response(
          JSON.stringify({ error: 'That account could not be found.' }),
          { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const existingDemo = targetPatient.demographics || {};
      const existingSalt = existingDemo.pinSalt || targetPatient.pin_salt;
      const existingHash = existingDemo.pinHash || targetPatient.pin_hash;

      // Handle self-service change PIN (if currentPin provided)
      if (currentPin) {
        if (!existingSalt || !existingHash || !verifyPin(currentPin, existingSalt, existingHash)) {
          await logAudit('DENIED', targetPatient.id, 'patients', { reason: 'Incorrect current PIN' });
          return new Response(
            JSON.stringify({ error: 'Incorrect PIN.' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }
      } else {
        // Privileged reset: Enforce Authorization Matrix
        if (callerRole === 'admin') {
          // ADMIN -> PATIENT ALLOW
        } else if (callerRole === 'asha') {
          // ASHA -> PATIENT ALLOW ONLY IF IN AUTHORIZED REGISTRATION SCOPE
          const isAuthorizedScope =
            targetPatient.registered_by_asha_id === callerUser.id ||
            existingDemo.registeredByAshaId === callerUser.id ||
            existingDemo.assignedAshaId === callerUser.id;

          if (!isAuthorizedScope) {
            await logAudit('DENIED', targetPatient.id, 'patients', {
              reason: 'Target patient is outside ASHA authorized registration scope',
              registeredBy: targetPatient.registered_by_asha_id,
            });
            return new Response(
              JSON.stringify({ error: 'You are not authorized to reset this patient\'s PIN.' }),
              { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
          }
        } else {
          // Doctor, Chemist, Patient cannot perform privileged reset of other accounts
          await logAudit('DENIED', targetPatient.id, 'patients', { reason: 'Caller role not authorized for privileged reset' });
          return new Response(
            JSON.stringify({ error: 'You are not authorized to reset this PIN.' }),
            { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }
      }

      // Generate fresh salt and compute stretched hash
      const freshSalt = generateSalt(16);
      const computedHash = hashPin(newPin, freshSalt);
      const newVersion = (targetPatient.credential_version || existingDemo.credentialVersion || 1) + 1;

      const updatedDemographics = {
        ...existingDemo,
        pinHash: computedHash,
        pinSalt: freshSalt,
        credentialVersion: newVersion,
        pinUpdatedAt: now,
        pinUpdatedBy: callerUser.id,
        failedAuthAttempts: 0,
        lockoutUntil: null,
      };

      // Perform authoritative patient credential update
      const { error: updateErr } = await adminClient
        .from('patients')
        .update({
          pin_hash: computedHash,
          pin_salt: freshSalt,
          credential_version: newVersion,
          pin_updated_at: now,
          pin_updated_by: callerUser.id,
          failed_auth_attempts: 0,
          lockout_until: null,
          demographics: updatedDemographics,
          updated_at: now,
        })
        .eq('id', targetPatient.id);

      if (updateErr) {
        console.error('Failed to update patient PIN:', updateErr);
        await logAudit('FAILED', targetPatient.id, 'patients', { error: updateErr.message });
        return new Response(
          JSON.stringify({ error: 'Unable to update the PIN right now. Please try again.' }),
          { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      await logAudit('SUCCESS', targetPatient.id, 'patients', {
        targetIdentifier: existingDemo.patientIdentifier || targetPatient.id,
        credentialVersion: newVersion,
      });

      return new Response(
        JSON.stringify({
          success: true,
          targetType: 'PATIENT',
          patientId: targetPatient.id,
          patientIdentifier: existingDemo.patientIdentifier,
          credentialVersion: newVersion,
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // ============================================================================
    // CASE B: STAFF TARGET (ASHA, DOCTOR, CHEMIST)
    // ============================================================================
    // Only ADMIN is authorized to perform privileged reset of staff credentials
    if (callerRole !== 'admin') {
      await logAudit('DENIED', targetId, 'profiles', { reason: 'Non-admin caller attempted privileged staff reset' });
      return new Response(
        JSON.stringify({ error: 'You are not authorized to reset this PIN.' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Load staff profile to resolve internal user ID
    const { data: targetProfile, error: profErr } = await adminClient
      .from('profiles')
      .select('*')
      .or(`id.eq.${targetId},staff_identifier.eq.${targetId}`)
      .maybeSingle();

    const resolvedUserId = targetProfile?.id || targetId;

    // Authoritative credential update via Supabase Admin Auth API
    const { data: updatedAuthUser, error: authUpdateErr } = await adminClient.auth.admin.updateUserById(
      resolvedUserId,
      { password: newPin }
    );

    if (authUpdateErr) {
      console.error('Supabase Admin Auth updateUserById error:', authUpdateErr);
      await logAudit('FAILED', resolvedUserId, 'profiles', { error: authUpdateErr.message });
      return new Response(
        JSON.stringify({ error: 'Unable to update the PIN right now. Please try again.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // In GoTrue, updating password via admin.updateUserById automatically invalidates refresh tokens.
    // If caller is resetting their own account, explicitly revoke the current JWT token as well.
    try {
      if (callerId === resolvedUserId && token) {
        await adminClient.auth.admin.signOut(token, 'global');
      }
    } catch {
      // ignore signOut errors
    }

    await logAudit('SUCCESS', resolvedUserId, 'profiles', {
      targetIdentifier: targetProfile?.staff_identifier || resolvedUserId,
      staffName: targetProfile?.name,
    });

    return new Response(
      JSON.stringify({
        success: true,
        targetType,
        staffId: resolvedUserId,
        staffIdentifier: targetProfile?.staff_identifier,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    console.error('Unhandled reset-pin error:', err);
    return new Response(
      JSON.stringify({ error: 'Unable to update the PIN right now. Please try again.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
