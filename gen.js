const axios = require('axios');
const https = require('https');
const net = require('net');
const fs = require('fs');
const path = require('path');

const LIVE_FILE = path.join(__dirname, 'live.txt');
const CHECK_TIMEOUT = 5000;
const CONCURRENT_LIMIT = 100;

const SOURCES = [
    {
        name: 'free-proxy-list.net',
        url: 'https://free-proxy-list.net',
        parser: (html) => {
            const matches = html.match(/<tr[^>]*>.*?<td>(\d+\.\d+\.\d+\.\d+)<\/td>\s*<td>(\d+)<\/td>.*?<\/tr>/gs);
            if (!matches) return [];
            return matches.map(m => {
                const ip = m.match(/<td>(\d+\.\d+\.\d+\.\d+)<\/td>/)?.[1];
                const port = m.match(/<td>\d+\.\d+\.\d+\.\d+<\/td>\s*<td>(\d+)<\/td>/)?.[1];
                return ip && port ? `${ip}:${port}` : null;
            }).filter(Boolean);
        }
    },
    {
        name: 'sslproxies.org',
        url: 'https://www.sslproxies.org',
        parser: (html) => {
            const matches = html.match(/<tr[^>]*>.*?<td>(\d+\.\d+\.\d+\.\d+)<\/td>\s*<td>(\d+)<\/td>.*?<\/tr>/gs);
            if (!matches) return [];
            return matches.map(m => {
                const ip = m.match(/<td>(\d+\.\d+\.\d+\.\d+)<\/td>/)?.[1];
                const port = m.match(/<td>\d+\.\d+\.\d+\.\d+<\/td>\s*<td>(\d+)<\/td>/)?.[1];
                return ip && port ? `${ip}:${port}` : null;
            }).filter(Boolean);
        }
    },
    {
        name: 'us-proxy.org',
        url: 'https://www.us-proxy.org',
        parser: (html) => {
            const matches = html.match(/<tr[^>]*>.*?<td>(\d+\.\d+\.\d+\.\d+)<\/td>\s*<td>(\d+)<\/td>.*?<\/tr>/gs);
            if (!matches) return [];
            return matches.map(m => {
                const ip = m.match(/<td>(\d+\.\d+\.\d+\.\d+)<\/td>/)?.[1];
                const port = m.match(/<td>\d+\.\d+\.\d+\.\d+<\/td>\s*<td>(\d+)<\/td>/)?.[1];
                return ip && port ? `${ip}:${port}` : null;
            }).filter(Boolean);
        }
    }
];

const COLORS = {
    reset: '\x1b[0m',
    bright: '\x1b[1m',
    dim: '\x1b[2m',
    red: '\x1b[31m',
    green: '\x1b[32m',
    yellow: '\x1b[33m',
    blue: '\x1b[34m',
    magenta: '\x1b[35m',
    cyan: '\x1b[36m',
    white: '\x1b[37m'
};

function colorize(text, color) {
    return `${COLORS[color] || COLORS.reset}${text}${COLORS.reset}`;
}

function printBanner() {
    console.log(colorize(`
   ▄████████         ▄███████▄    ▄████████  ▄██████▄  ▀████    ▐████▀ ▄██   ▄   
  ███    ███        ███    ███   ███    ███ ███    ███   ███▌   ████▀  ███   ██▄ 
  ███    █▀         ███    ███   ███    ███ ███    ███    ███  ▐███    ███▄▄▄███ 
  ███               ███    ███  ▄███▄▄▄▄██▀ ███    ███    ▀███▄███▀    ▀▀▀▀▀▀███ 
▀███████████      ▀█████████▀  ▀▀███▀▀▀▀▀   ███    ███    ████▀██▄     ▄██   ███ 
         ███        ███        ▀███████████ ███    ███   ▐███  ▀███    ███   ███ 
   ▄█    ███        ███          ███    ███ ███    ███  ▄███     ███▄  ███   ███ 
 ▄████████▀        ▄████▀        ███    ███  ▀██████▀  ████       ███▄  ▀█████▀  
                                 ███    ███                                      5proxy
   ${colorize('PROXY GENERATOR v2.0', 'cyan')}  |  ${colorize('CLI Based - Lightning Fast', 'yellow')}
   ${colorize('====================================================', 'dim')}
`, 'bright'));
}

function printStatus(source, count, status) {
    const icon = status === 'ok' ? colorize('[+]', 'green') : colorize('[-]', 'red');
    const name = colorize(source.padEnd(22), 'cyan');
    const cnt = colorize(String(count).padStart(4), 'yellow');
    const label = status === 'ok' ? colorize('proxies scraped', 'green') : colorize('failed', 'red');
    console.log(`  ${icon} ${name} ${cnt} ${label}`);
}

function printCheckResult(proxy, ok, errMsg) {
    const icon = ok ? colorize('[LIVE]', 'green') : colorize('[DEAD]', 'red');
    const proxyStr = colorize(proxy.padEnd(35), ok ? 'green' : 'dim');
    const err = ok ? '' : colorize(`  (${errMsg})`, 'dim');
    console.log(`  ${icon} ${proxyStr}${err}`);
}

function printProgress(current, total, live) {
    const pct = ((current / total) * 100).toFixed(1);
    process.stdout.write(`\r  ${colorize('>>', 'yellow')} ${colorize('Progress:', 'cyan')} ${colorize(current + '/' + total, 'white')} ${colorize('(' + pct + '%)', 'dim')}  ${colorize('Live:', 'green')} ${colorize(live, 'green')}     `);
}

function printSummary(total, live) {
    const dead = total - live;
    console.log(colorize(`
   ${'='.repeat(52)}
   ${colorize('SCAN COMPLETE', 'bright')}  |  ${colorize('Results:', 'cyan')}
   ${'-'.repeat(52)}
   ${colorize('Total Proxies:', 'cyan')}  ${colorize(String(total).padStart(6), 'yellow')}
   ${colorize('Live Proxies:', 'green')}   ${colorize(String(live).padStart(6), 'green')}
   ${colorize('Dead Proxies:', 'red')}    ${colorize(String(dead).padStart(6), 'red')}
   ${colorize('Success Rate:', 'cyan')}   ${colorize((live / total * 100).toFixed(1).padStart(6) + '%', 'yellow')}
   ${'='.repeat(52)}
   ${colorize('Output:', 'cyan')} ${colorize(LIVE_FILE, 'yellow')}
   ${'='.repeat(52)}
`, 'bright'));
}

async function fetchSource(source) {
    try {
        const agent = new https.Agent({ rejectUnauthorized: false });
        const response = await axios.get(source.url, {
            timeout: 15000,
            httpsAgent: agent,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            }
        });
        const proxies = source.parser(response.data);
        printStatus(source.name, proxies.length, 'ok');
        return proxies;
    } catch (err) {
        printStatus(source.name, 0, 'fail');
        return [];
    }
}

async function fetchAllProxies() {
    console.log(colorize('  [PHASE 1] Scraping proxy sources...\n', 'magenta'));
    const results = await Promise.all(SOURCES.map(s => fetchSource(s)));
    const allProxies = results.flat();
    console.log(`\n  ${colorize('>>', 'yellow')} ${colorize('Total scraped proxies:', 'cyan')} ${colorize(allProxies.length, 'green')}\n`);
    return allProxies;
}

function checkProxy(proxy) {
    const [host, port] = proxy.split(':');
    return new Promise((resolve) => {
        const socket = new net.Socket();
        let resolved = false;

        socket.setTimeout(CHECK_TIMEOUT);

        socket.on('connect', () => {
            if (!resolved) {
                resolved = true;
                socket.destroy();
                resolve({ proxy, ok: true, err: '' });
            }
        });

        socket.on('error', (err) => {
            if (!resolved) {
                resolved = true;
                socket.destroy();
                resolve({ proxy, ok: false, err: err.code || 'ERROR' });
            }
        });

        socket.on('timeout', () => {
            if (!resolved) {
                resolved = true;
                socket.destroy();
                resolve({ proxy, ok: false, err: 'TIMEOUT' });
            }
        });

        socket.connect(parseInt(port), host);
    });
}

async function checkAllProxies(proxies) {
    console.log(colorize(`  [PHASE 2] Testing ${proxies.length} proxies (timeout: ${CHECK_TIMEOUT}ms)...\n`, 'magenta'));

    const results = [];
    let liveCount = 0;

    for (let i = 0; i < proxies.length; i += CONCURRENT_LIMIT) {
        const batch = proxies.slice(i, i + CONCURRENT_LIMIT);
        const batchResults = await Promise.all(batch.map(p => checkProxy(p)));

        batchResults.forEach(r => {
            if (r.ok) liveCount++;
            results.push(r);
        });

        printProgress(Math.min(i + CONCURRENT_LIMIT, proxies.length), proxies.length, liveCount);
    }

    console.log('\n');

    results.forEach(r => printCheckResult(r.proxy, r.ok, r.err));

    const live = results.filter(r => r.ok).map(r => `http://${r.proxy}`);
    fs.writeFileSync(LIVE_FILE, live.join('\n'), 'utf8');
    printSummary(proxies.length, live.length);
    return live;
}

async function main() {
    printBanner();
    const startTime = Date.now();

    const proxies = await fetchAllProxies();
    if (proxies.length === 0) {
        console.log(colorize('  [!] No proxies found. Exiting.', 'red'));
        process.exit(1);
    }

    await checkAllProxies(proxies);

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);
    console.log(`  ${colorize('Time elapsed:', 'cyan')} ${colorize(elapsed + 's', 'yellow')}\n`);
    process.exit(0);
}

process.on('SIGINT', () => {
    console.log(colorize('\n  [!] Interrupted by user', 'red'));
    process.exit(0);
});

main();