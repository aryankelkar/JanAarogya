import WebSocket from 'ws';

async function main() {
  const res = await fetch('http://localhost:8081/json/list');
  const targets = await res.json();
  const target = targets[targets.length - 1];
  console.log('Connecting to target:', target.id, target.webSocketDebuggerUrl);

  const ws = new WebSocket(target.webSocketDebuggerUrl);

  ws.on('open', () => {
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.enable' }));
    ws.send(JSON.stringify({ id: 2, method: 'Log.enable' }));

    const expr = `
      (() => {
        try {
          const g = globalThis;
          const found = {};
          for (const k of Object.getOwnPropertyNames(g)) {
            if (/sqlite|expo/i.test(k)) {
              found[k] = typeof g[k];
            }
          }
          if (g.expo && g.expo.modules) {
            found['expo.modules'] = Object.keys(g.expo.modules);
          }
          return found;
        } catch (e) {
          return { error: e.message };
        }
      })()
    `;

    ws.send(JSON.stringify({
      id: 10,
      method: 'Runtime.evaluate',
      params: {
        expression: expr,
        returnByValue: true,
      }
    }));
  });

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.id === 10) {
      console.log('EVAL RESULT:', JSON.stringify(msg.result, null, 2));
      process.exit(0);
    }
  });

  setTimeout(() => {
    console.log('Timed out');
    process.exit(1);
  }, 6000);
}

main().catch(console.error);
