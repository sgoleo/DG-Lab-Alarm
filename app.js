'use strict';
const el = id => document.getElementById(id);
const toast = new Notyf();
let choosing = false;
let phase = 'offline', epoch = 0, nextFrame, index = 0;
let deadline = Infinity;
const alarm = new Alarm(() => {
    el('confirm').hidden = false;
    el('reminder').textContent = '時間到了。確認周圍安全，並檢查通道設定。';
    toast.success('提醒時間已到');
}, () => stop());

function log(text) {
    const row = document.createElement('div');
    row.textContent = new Date().toLocaleTimeString() + '　' + text;
    const box = el('log');
    box.append(row);
    if (box.childElementCount > 80) box.firstChild.remove();
    box.scrollTop = box.scrollHeight;
}

function state(name) {
    phase = name;
    el('status').textContent = {offline:'尚未連線', connecting:'連線中', ready:'已連線', running:'輸出中', stopping:'停止中'}[name];
    el('connect').disabled = name !== 'offline' || choosing;
    el('disconnect').disabled = !['ready','running'].includes(name);
    el('start').disabled = el('confirm').disabled = name !== 'ready';
    el('schedule').disabled = name !== 'ready' && name !== 'offline';
    for (const id of ['a','b','wave']) el(id).disabled = !['ready','running'].includes(name);
}

function showValues(values, sync) {
    ['a','b'].forEach((id,i) => {
        el(id+'r').textContent = values?.[i] ?? '—';
        if (sync) el(id+'v').textContent = el(id).value = values?.[i] ?? 0;
    });
}

const device = new Coyote((values, physical) => {
    if (phase !== 'running') return;
    if (physical) {
        // A hardware adjustment takes precedence, including during a pending change.
        showValues(values, true);
        if (device.pending || values.every(v => !v)) void stop();
    } else showValues(values, true);
}, () => { void stop(true); log('連線中斷，請確認裝置已停止'); });

function cancel() {
    ++epoch;
    clearTimeout(nextFrame);
    alarm.cancel();
    el('confirm').hidden = true;
    el('time').value = '';
    el('reminder').textContent = '未設定提醒。切到背景會取消計時並停止輸出。';
}

async function stop(disconnect = false) {
    if (phase === 'stopping') return;
    const previous = phase;
    cancel();
    const token = epoch;
    state('stopping');
    showValues(null, true);
    if (device.tx && (previous === 'running' || previous === 'ready')) {
        try { await device.reset(); }
        catch { disconnect = true; log('無法確認歸零，請立即檢查裝置並關機'); }
    } else disconnect = true;
    if (token !== epoch) return;
    if (disconnect) device.close();
    state(device.device ? 'ready' : 'offline');
    log('已停止傳送並取消提醒');
}

async function tick(token) {
    if (token !== epoch || phase !== 'running') return;
    if (document.hidden || performance.now() >= deadline) return stop();
    const started = performance.now();
    const wave = waves[el('wave').value];
    try {
        await device.send(wave[index % wave.length], [+el('a').value, +el('b').value]);
        if (token !== epoch) return;
        ++index;
        nextFrame = setTimeout(() => tick(token), Math.max(0, 100 - (performance.now() - started)));
    } catch (error) {
        if (token !== epoch) return;
        log(error.message);
        await stop(true);
    }
}

function start(timed) {
    if (phase !== 'ready' || document.hidden) return;
    cancel();
    deadline = timed ? performance.now() + 10000 : Infinity;
    if (timed) alarm.startTimed();
    state('running');
    index = 0;
    log(timed ? '已確認，最多傳送 10 秒' : '手動開始');
    void tick(epoch);
}

el('connect').onclick = async () => {
    if (!navigator.bluetooth) return toast.error('請使用支援 Web Bluetooth 的瀏覽器與安全來源');
    choosing = true;
    state('connecting');
    const token = epoch;
    try {
        await device.connect(navigator.bluetooth);
        if (token !== epoch || document.hidden) { device.close(); state('offline'); return; }
        state('ready');
        log('已訂閱 B1 回報');
    } catch (error) {
        if (token === epoch) { state('offline'); log(error.message); }
    } finally { choosing = false; state(phase); }
};
el('disconnect').onclick = () => stop(true);
el('start').onclick = () => start(false);
el('confirm').onclick = () => start(true);
el('stop').onclick = () => stop();
el('schedule').onclick = () => {
    try {
        const next = alarm.schedule(el('time').value);
        el('confirm').hidden = true;
        el('reminder').textContent = '將於 ' + next.toLocaleString() + ' 提醒，需手動確認。';
    } catch { toast.error('請先選擇時間'); }
};
for (const id of ['a','b']) el(id).oninput = () => { el(id+'v').textContent = el(id).value; };
window.addEventListener('keydown', event => { if (event.key === 'Escape') void stop(); });
window.addEventListener('pagehide', () => stop(true));
document.addEventListener('visibilitychange', () => { if (document.hidden) void stop(); });
state('offline');
log('等待連線');
