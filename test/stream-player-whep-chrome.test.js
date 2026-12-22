'use strict';
// ov-stream-player.js in real Chrome (plan-streaming-core-1218): the built-in WHEP tech negotiates a one-shot SDP
// offer with a real RTCPeerConnection peer that refuses offers without gathered ICE candidates. The answer is a real
// peer answer carrying a Location resource, real media reaches the video (loadeddata resolves playback), and stop()
// DELETEs the Location and removes the video.
const assert = require('assert'), dgram = require('dgram'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('stream-player-whep-chrome: skipped (no Chrome)'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
let stunPort = 0;
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>WHEP</title></head><body><div id="box"></div>
<script src="/ov-stream-player.js"></script>
<script>
window.__log = [];
window.__deletes = [];
window.__fatal = null;
window.addEventListener('error', (e) => { window.__fatal = 'error: ' + (e.message || e.error); });
window.addEventListener('unhandledrejection', (e) => { window.__fatal = 'rejection: ' + (e.reason && e.reason.message || e.reason); });
const waitIce = (pc) => new Promise((resolve) => {
    if (pc.iceGatheringState === 'complete') return resolve();
    let done = false;
    const finish = () => {
        if (done) return;
        done = true;
        pc.removeEventListener('icegatheringstatechange', onState);
        clearTimeout(timer);
        resolve();
    };
    const onState = () => { if (pc.iceGatheringState === 'complete') finish(); };
    const timer = setTimeout(finish, 5000);
    pc.addEventListener('icegatheringstatechange', onState);
    onState();
});
const cleanupPeer = () => {
    try { if (window.__answerer) window.__answerer.close(); } catch { /* closed */ }
    try { if (window.__painter) clearInterval(window.__painter); } catch { /* stopped */ }
    try { if (window.__localStream) for (const track of window.__localStream.getTracks()) track.stop(); } catch { /* stopped */ }
    window.__answerer = null;
    window.__localStream = null;
    window.__painter = null;
};
// The forge runner may have only a loopback interface, so Chrome gathers no host candidate. A fixed local
// STUN echo gives both real peers an srflx candidate on loopback, keeping the gathered-candidate requirement real.
const NativePC = window.RTCPeerConnection;
window.RTCPeerConnection = function (config = {}) {
    return new NativePC({ ...config, iceServers: [{ urls: 'stun:127.0.0.1:__STUN_PORT__' }] });
};
window.RTCPeerConnection.prototype = NativePC.prototype;
window.fetch = async (url, opts = {}) => {
    const target = String(url);
    const method = opts.method || 'GET';
    if (target === 'https://live.example/whep/agent/ags_1' && method === 'POST') {
        const offerSdp = String(opts.body || '');
        window.__offerHeaders = opts.headers;
        window.__offerCredentials = opts.credentials;
        window.__offerHasCandidate = /a=candidate:/.test(offerSdp);
        if (!window.__offerHasCandidate) throw new Error('WHEP offer has no gathered ICE candidates');
        try {
            const answerer = new RTCPeerConnection({ iceServers: [], bundlePolicy: 'max-bundle' });
            window.__answerer = answerer;
            // A real captured canvas stream gives the peer a permission-free fake video source on every Chrome runner.
            const canvas = document.createElement('canvas');
            canvas.width = 320; canvas.height = 180;
            const ctx = canvas.getContext('2d');
            let frame = 0;
            const paint = () => {
                ctx.fillStyle = frame % 2 ? '#0a6' : '#06a';
                ctx.fillRect(0, 0, 320, 180);
                ctx.fillStyle = '#fff';
                ctx.fillText('frame ' + frame, 20, 40);
                frame++;
            };
            paint();
            window.__painter = setInterval(paint, 50);
            const stream = canvas.captureStream(15);
            window.__localStream = stream;
            for (const track of stream.getTracks()) answerer.addTrack(track, stream);
            await answerer.setRemoteDescription({ type: 'offer', sdp: offerSdp });
            const answer = await answerer.createAnswer();
            await answerer.setLocalDescription(answer);
            await waitIce(answerer);
            const answerSdp = answerer.localDescription.sdp;
            window.__answerHasCandidate = /a=candidate:/.test(answerSdp);
            return new Response(answerSdp, {
                status: 201,
                headers: { 'Content-Type': 'application/sdp', Location: 'https://live.example/whep/agent/ags_1/res_1' },
            });
        } catch (err) {
            window.__peerError = String(err && err.message || err);
            throw err;
        }
    }
    if (target === 'https://live.example/whep/agent/ags_1/res_1' && method === 'DELETE') {
        window.__deletes.push(target);
        window.__deleteCredentials = opts.credentials;
        cleanupPeer();
        return new Response(null, { status: 204 });
    }
    throw new Error('unexpected fetch ' + method + ' ' + target);
};
window.__start = () => {
    window.__ctl = OVStreamPlayer.play(document.getElementById('box'), [
        { tech: 'whep', url: 'https://live.example/whep/agent/ags_1', latency_class: 'realtime', path: 'passthrough', audience: 'public', authorization: 'anonymous' },
    ], {
        allowLoopback: true, startTimeoutMs: 20000,
        onTech: (t) => window.__log.push('tech ' + t.tech),
        onError: (e) => window.__log.push('error ' + e.code + ' ' + e.message),
    });
};
</script></body></html>`;
const server = http.createServer((req, res) => {
    if (req.url === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE.replace(/__STUN_PORT__/g, String(stunPort))); }
    if (req.url === '/ov-stream-player.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-stream-player.js'))); }
    res.writeHead(404); res.end();
});
async function createStunEcho() {
    const sock = dgram.createSocket('udp4');
    sock.on('message', (msg, rinfo) => {
        if (!msg || msg.length < 20 || msg.readUInt16BE(0) !== 0x0001 || msg.readUInt32BE(4) !== 0x2112A442) return;
        const tx = msg.subarray(8, 20);
        const hdr = Buffer.alloc(20);
        hdr.writeUInt16BE(0x0101, 0); hdr.writeUInt16BE(12, 2); hdr.writeUInt32BE(0x2112A442, 4); tx.copy(hdr, 8);
        const port = rinfo.port ^ 0x2112;
        const ip = rinfo.address.split('.').map(Number);
        const attr = Buffer.from([0x00, 0x20, 0x00, 0x08, 0x00, 0x01, (port >> 8) & 255, port & 255,
            ip[0] ^ 0x21, ip[1] ^ 0x12, ip[2] ^ 0xa4, ip[3] ^ 0x42]);
        sock.send(Buffer.concat([hdr, attr]), rinfo.port, rinfo.address);
    });
    await new Promise((ok) => sock.bind(0, '127.0.0.1', ok));
    return { sock, port: sock.address().port };
}
(async () => {
    const stun = await createStunEcho();
    stunPort = stun.port;
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({
        tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ovsp-whep-')),
        // The forge runner may have only a loopback interface: let Chrome gather a loopback host candidate so the
        // real WHEP peer still gets the gathered-candidate offer it requires.
        args: ['--allow-loopback-in-peer-connection', '--autoplay-policy=no-user-gesture-required'],
    });
    try {
        const ctx = await browser.newContext();
        const p = await h.openPage(browser, ctx, { width: 640, height: 480 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 8000 });
        await p.evaluate('window.__start()');
        const probe = async () => JSON.parse(await p.evaluate(`JSON.stringify({
            current: window.__ctl && window.__ctl.current && window.__ctl.current.tech || null,
            log: window.__log, peerError: window.__peerError || null, fatal: window.__fatal || null,
            offerHasCandidate: window.__offerHasCandidate || null, answerHasCandidate: window.__answerHasCandidate || null,
        })`));
        try {
            await h.eventually(async () => {
                const now = await probe();
                assert.strictEqual(now.current, 'whep', `the WHEP tech is playing (${JSON.stringify(now)})`);
                assert.ok(await p.evaluate('document.querySelector("#box video").readyState >= 2'), 'the real peer media reached loadeddata');
            }, { timeout: 20000, every: 100 });
        } catch (err) {
            throw new Error(`${err.message} state=${JSON.stringify(await probe())}`);
        }
        const state = JSON.parse(await p.evaluate(`JSON.stringify({
            log: window.__log,
            offerHasCandidate: window.__offerHasCandidate,
            answerHasCandidate: window.__answerHasCandidate,
            offerHeaders: window.__offerHeaders,
            offerCredentials: window.__offerCredentials,
            peerError: window.__peerError,
            deletes: window.__deletes,
            videos: document.querySelectorAll('#box video').length,
        })`));
        assert.deepStrictEqual(state.log, ['tech whep'], `the one-shot offer played (${JSON.stringify(state.log)})`);
        assert.strictEqual(state.offerHasCandidate, true, 'the POSTed offer carries gathered ICE candidates');
        assert.strictEqual(state.answerHasCandidate, true, 'the real peer answer carries gathered ICE candidates');
        assert.strictEqual(state.peerError || null, null, 'the real peer negotiated without error');
        assert.strictEqual(state.offerHeaders['Content-Type'], 'application/sdp');
        assert.strictEqual(state.offerHeaders.Accept, 'application/sdp');
        assert.strictEqual(state.offerCredentials, 'omit');
        assert.strictEqual(state.videos, 1);
        await p.evaluate('window.__ctl.stop()');
        assert.strictEqual(await p.evaluate('document.querySelectorAll("#box video").length'), 0, 'stop() removes the video');
        await h.eventually(async () => {
            assert.deepStrictEqual(JSON.parse(await p.evaluate('JSON.stringify(window.__deletes)')), ['https://live.example/whep/agent/ags_1/res_1'],
                'stop() DELETEs the resource Location');
        }, { timeout: 5000 });
        const after = JSON.parse(await p.evaluate('JSON.stringify({ deleteCredentials: window.__deleteCredentials, log: window.__log })'));
        assert.strictEqual(after.deleteCredentials, 'omit');
        assert.deepStrictEqual(after.log, ['tech whep']);
        await ctx.dispose();
        console.log('stream-player-whep-chrome: real peer requires gathered candidates; one-shot offer answers, plays media and DELETEs Location');
    } finally {
        await browser.close().catch(() => {});
        stun.sock.close();
        server.closeAllConnections();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
