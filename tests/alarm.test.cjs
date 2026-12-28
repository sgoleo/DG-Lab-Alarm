const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function fixture() {
    const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    const elements = {}, events = {}, writes = [], timers = new Map();
    const target = {
        addEventListener: (id, fn) => events[id] = fn,
        removeEventListener: id => delete events[id]
    };
    for (const [, id] of read('Alarm.html').matchAll(/id="(.*?)"/g)) {
        elements[id] = { value: id === 'wave' ? 'a' : 0, append() {} };
    }
    const tx = { properties: { write: true }, async writeValueWithResponse(data) { writes.push(data); } };
    const rx = { ...target, async startNotifications() {} };
    const service = { async getCharacteristic(id) { return id === 0x150a ? tx : rx; } };
    const gatt = { connected: true, disconnect() { this.connected = false; },
        async getPrimaryService(id) { assert.equal(id, 0x180c); return service; } };
    const context = vm.createContext({
        navigator: { bluetooth: { requestDevice: async () => ({...target, gatt}) } },
        window: target, document: {...target, getElementById: id => elements[id], createElement: () => ({})},
        Notyf: class { success() {} error() {} }, performance,
        setTimeout(fn, ms) { timers.set(fn, ms); return fn; }, clearTimeout: id => timers.delete(id)
    });
    const run = code => vm.runInContext(code, context);
    for (const file of ['waves.js','bluetooth.js','alarm.js','app.js']) run(read(file));
    return { run, elements, timers, events, writes, tx };
}

test('all 49 V3 frames, B1 acknowledgement and physical dial', async () => {
    const { run, elements, events, writes } = fixture();
    await elements.connect.onclick();
    for (const w of run('Object.values(waves).flat()')) await run("device.send('" + w + "',[0,0])");
    assert.equal(writes.length, 50);
    assert.ok(writes.every(b => b.length === 20 && b[0] === 0xb0));
    await run('device.send(waves.a[0],[1,0])');
    const seq = writes.at(-1)[1] >> 4;
    assert.ok(seq);
    await run('device.send(waves.a[0],[1,0])');
    assert.equal(writes.at(-1)[1], 0);
    const notify = (id, value) => events.characteristicvaluechanged({
        target: { value: new DataView(Uint8Array.of(0xb1, id, value, 0).buffer) }
    });
    notify(2, 5);
    assert.ok(run('device.pending'));
    notify(seq, 1);
    elements.a.value = 1;
    assert.equal(run('device.pending'), null);
    elements.start.onclick();
    notify(0, 2);
    assert.equal(elements.a.value, 2);
    events.gattserverdisconnected();
    assert.equal(run('phase'), 'offline');
    assert.equal(elements.a.value, 0);
});

test('reminder requires confirmation, stop cancels deadline and pending alarms', async () => {
    const { run, elements, timers, writes } = fixture();
    await elements.connect.onclick();
    elements.time.value = '12:00';
    elements.schedule.onclick();
    const [ring] = timers.keys();
    timers.delete(ring);
    ring();
    assert.equal(writes.length, 1);
    assert.equal(elements.confirm.hidden, false);
    elements.confirm.onclick();
    await new Promise(setImmediate);
    assert.ok([...timers.values()].includes(10000));
    await elements.stop.onclick();
    assert.equal(timers.size, 0);
    assert.equal(run('phase'), 'ready');
    elements.time.value = '12:00';
    elements.schedule.onclick();
    await elements.stop.onclick();
    assert.equal(timers.size, 0);
});

test('failed write does not advance the wave and closes connection', async () => {
    const { run, elements, timers, tx } = fixture();
    await elements.connect.onclick();
    tx.writeValueWithResponse = async () => { throw Error('test'); };
    elements.start.onclick();
    await new Promise(setImmediate);
    assert.equal(run('index'), 0);
    assert.equal(run('phase'), 'offline');
    assert.equal(timers.size, 0);
});

test('reject invalid frames and disallow concurrent writes', async () => {
    const { run, elements, tx } = fixture();
    await elements.connect.onclick();
    await assert.rejects(run("device.send('0000000000000000',[0,0])"));
    await assert.rejects(run('device.send(waves.a[0],[201,0])'));
    let finish;
    tx.writeValueWithResponse = () => new Promise(resolve => finish = resolve);
    const first = run('device.send(waves.a[0],[0,0])');
    await assert.rejects(run('device.send(waves.a[0],[0,0])'));
    finish();
    await first;
});

test('stop waits for an in-flight write then sends exactly one zero frame', async () => {
    const { elements, timers, tx, writes, run } = fixture();
    await elements.connect.onclick();
    const original = tx.writeValueWithResponse;
    let finish;
    tx.writeValueWithResponse = () => new Promise(resolve => finish = resolve);
    elements.start.onclick();
    const stopping = elements.stop.onclick();
    tx.writeValueWithResponse = original;
    finish();
    await stopping;
    assert.equal(run('phase'), 'ready');
    assert.equal(writes.length, 2);
    assert.deepEqual(Array.from(writes.at(-1).slice(0,4)), [176,15,0,0]);
    assert.equal(timers.size, 0);
});

test('visibility loss cancels the alarm without resuming on return', async () => {
    const { run, elements, events, timers } = fixture();
    await elements.connect.onclick();
    elements.time.value = '12:00';
    elements.schedule.onclick();
    run('document.hidden = true');
    events.visibilitychange();
    await new Promise(setImmediate);
    run('document.hidden = false');
    events.visibilitychange();
    assert.equal(timers.size, 0);
    assert.equal(run('phase'), 'ready');
    assert.equal(elements.confirm.hidden,true);
});
