async function checkFunctionDeployment() {
  const url = 'https://nvmmggmyzivmdyiylfip.supabase.co/functions/v1/create-staff-account';
  const anonKey = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

  console.log(`Checking Edge Function at ${url}...`);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'apikey': anonKey,
        'Authorization': `Bearer ${anonKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });

    console.log(`HTTP Status: ${res.status} ${res.statusText}`);
    const text = await res.text();
    console.log('Response body:', text);
  } catch (err) {
    console.error('Fetch error:', err);
  }
}

checkFunctionDeployment();
