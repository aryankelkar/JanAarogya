import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const supabaseKey = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(supabaseUrl, supabaseKey);

async function checkAdminProfile() {
  const adminId = '8f9625ec-cdf0-4de3-9e41-67d6c8bc2c88';

  console.log(`Checking profile for admin ${adminId}...`);
  const { data: profile, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', adminId)
    .maybeSingle();

  console.log('Profile query result:', { profile, error });

  if (!profile) {
    console.log('Admin profile not found in Supabase public.profiles! Inserting admin profile row...');
    const { data: inserted, error: insertError } = await supabase
      .from('profiles')
      .upsert({
        id: adminId,
        role: 'admin',
        name: 'District Health Administrator',
        email: 'admin@janaarogya.in',
        status: 'active',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .maybeSingle();

    console.log('Insert result:', { inserted, insertError });
  }
}

checkAdminProfile();
