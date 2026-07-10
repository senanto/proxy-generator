const axios = require('axios');
const https = require('https');
const net = require('net');
const fs = require('fs');
const path = require('path');

const LIVE_FILE = path.join(__dirname, 'live.txt');
const CHECK_TIMEOUT = 5000;
const CONCURRENT_LIMIT = 100;

const SOURCES = [
  { name: 'free-proxy-list.net', url: 'https://free-proxy-list.net' },
  { name: 'sslproxies.org', url: 'https://www.sslproxies.org' },
  { name: 'us-proxy.org', url: 'https://www.us-proxy.org' }
];

const C = {
  reset: '\x1b[0m', bright: '\x1b[1m', dim: '\x1b[2m',
  red: '\x1b[31m', green: '\x1b[32m', yellow: '\x1b[33m',
  cyan: '\x1b[36m', magenta: '\x1b[35m', white: '\x1b[37m'
};
const color = (t, c) => `${C[c] || C.reset}${t}${C.reset}`;

const parseProxies = (html) => {
  const rows = html.match(/<tr[^>]*>.*?<td>(\d+\.\d+\.\d+\.\d+)<\/td>\s*<td>(\d+)<\/td>.*?<\/tr>/gs);
  if (!rows) return [];
  return rows.map(r => {
    const ip = r.match(/<td>(\d+\.\d+\.\d+\.\d+)<\/td>/)?.[1];
    const port = r.match(/<td>\d+\.\d+\.\d+\.\d+<\/td>\s*<td>(\d+)<\/td>/)?.[1];
    return ip && port ? `${ip}:${port}` : null;
  }).filter(Boolean);
};

const fetchSource = async (source) => {
  try {
    const agent = new https.Agent({ rejectUnauthorized: false });
    const res = await axios.get(source.url, {
      timeout: 15000,
      httpsAgent: agent,
      headers: { 'User-Agent': 'Mozilla/5.0' }
    });
    const proxies = parseProxies(res.data);
    console.log(`  ${color('[+]', 'green')} ${color(source.name.padEnd(22), 'cyan')} ${color(String(proxies.length).padStart(4), 'yellow')} ${color('proxies scraped', 'green')}`);
    return proxies;
  } catch (_) {
    console.log(`  ${color('[-]', 'red')} ${color(source.name.padEnd(22), 'cyan')} ${color('0', 'yellow').padStart(4)} ${color('failed', 'red')}`);
    return [];
  }
};

const checkProxy = (proxy) => {
  const [host, port] = proxy.split(':');
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let done = false;
    socket.setTimeout(CHECK_TIMEOUT);
    const finish = (ok, err = '') => { if (!done) { done = true; socket.destroy(); resolve({ proxy, ok, err }); } };
    socket.on('connect', () => finish(true));
    socket.on('error', (e) => finish(false, e.code || 'ERROR'));
    socket.on('timeout', () => finish(false, 'TIMEOUT'));
    socket.connect(parseInt(port), host);
  });
};

const printBanner = () => {
  console.log(color(`
   ▄████████         ▄███████▄    ▄████████  ▄██████▄  ▀████    ▐████▀ ▄██   ▄   
  ███    ███        ███    ███   ███    ███ ███    ███   ███▌   ████▀  ███   ██▄ 
  ███    █▀         ███    ███   ███    ███ ███    ███    ███  ▐███    ███▄▄▄███ 
  ███               ███    ███  ▄███▄▄▄▄██▀ ███    ███    ▀███▄███▀    ▀▀▀▀▀▀███ 
▀███████████      ▀█████████▀  ▀▀███▀▀▀▀▀   ███    ███    ████▀██▄     ▄██   ███ 
         ███        ███        ▀███████████ ███    ███   ▐███  ▀███    ███   ███ 
   ▄█    ███        ███          ███    ███ ███    ███  ▄███     ███▄  ███   ███ 
 ▄████████▀        ▄████▀        ███    ███  ▀██████▀  ████       ███▄  ▀█████▀  
                                 ███    ███                                      5proxy
   ${color('PROXY GENERATOR v2.0', 'cyan')}  |  ${color('CLI Based - Lightning Fast', 'yellow')}
   ${color('====================================================', 'dim')}
`, 'bright'));
};

const main = async () => {
  printBanner();
  const start = Date.now();
  console.log(color('  [PHASE 1] Scraping proxy sources...\n', 'magenta'));
  const allProxies = (await Promise.all(SOURCES.map(fetchSource))).flat();
  if (allProxies.length === 0) {
    console.log(color('  [!] No proxies found. Exiting.', 'red'));
    process.exit(1);
  }
  console.log(`\n  ${color('>>', 'yellow')} ${color('Total scraped proxies:', 'cyan')} ${color(allProxies.length, 'green')}\n`);
  
  console.log(color(`  [PHASE 2] Testing ${allProxies.length} proxies (timeout: ${CHECK_TIMEOUT}ms)...\n`, 'magenta'));
  let liveCount = 0, results = [];
  for (let i = 0; i < allProxies.length; i += CONCURRENT_LIMIT) {
    const batch = allProxies.slice(i, i + CONCURRENT_LIMIT);
    const batchRes = await Promise.all(batch.map(checkProxy));
    batchRes.forEach(r => { if (r.ok) liveCount++; results.push(r); });
    const pct = ((Math.min(i + CONCURRENT_LIMIT, allProxies.length) / allProxies.length) * 100).toFixed(1);
    process.stdout.write(`\r  ${color('>>', 'yellow')} ${color('Progress:', 'cyan')} ${color(Math.min(i + CONCURRENT_LIMIT, allProxies.length) + '/' + allProxies.length, 'white')} ${color('(' + pct + '%)', 'dim')}  ${color('Live:', 'green')} ${color(liveCount, 'green')}     `);
  }
  console.log('\n');
  results.forEach(r => {
    const icon = r.ok ? color('[LIVE]', 'green') : color('[DEAD]', 'red');
    console.log(`  ${icon} ${color(r.proxy.padEnd(35), r.ok ? 'green' : 'dim')}${r.ok ? '' : color('  (' + r.err + ')', 'dim')}`);
  });

  const liveProxies = results.filter(r => r.ok).map(r => `http://${r.proxy}`);
  fs.writeFileSync(LIVE_FILE, liveProxies.join('\n'), 'utf8');
  
  const total = allProxies.length, live = liveProxies.length, dead = total - live;
  console.log(color(`
   ${'='.repeat(52)}
   ${color('SCAN COMPLETE', 'bright')}  |  ${color('Results:', 'cyan')}
   ${'-'.repeat(52)}
   ${color('Total Proxies:', 'cyan')}  ${color(String(total).padStart(6), 'yellow')}
   ${color('Live Proxies:', 'green')}   ${color(String(live).padStart(6), 'green')}
   ${color('Dead Proxies:', 'red')}    ${color(String(dead).padStart(6), 'red')}
   ${color('Success Rate:', 'cyan')}   ${color((live / total * 100).toFixed(1).padStart(6) + '%', 'yellow')}
   ${'='.repeat(52)}
   ${color('Output:', 'cyan')} ${color(LIVE_FILE, 'yellow')}
   ${'='.repeat(52)}
`, 'bright'));
  console.log(`  ${color('Time elapsed:', 'cyan')} ${color(((Date.now() - start) / 1000).toFixed(2) + 's', 'yellow')}\n`);
};

process.on('SIGINT', () => { console.log(color('\n  [!] Interrupted by user', 'red')); process.exit(0); });
main();
