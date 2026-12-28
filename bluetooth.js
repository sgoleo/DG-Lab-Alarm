'use strict';

// The transport owns exactly one GATT connection and at most one write.
class Coyote {
    constructor(onState, onLoss) {
        this.onState = onState;
        this.onLoss = onLoss;
        this.actual = [0, 0];
        this.seq = 0;
        this.changed = event => this.report(event.target.value);
        this.lost = () => { this.close(); this.onLoss(); };
    }

    async connect(bluetooth) {
        const device = await bluetooth.requestDevice({
            filters: [{ name: '47L121000' }], optionalServices: [0x180c]
        });
        this.device = device;
        device.addEventListener('gattserverdisconnected', this.lost);
        try {
            const server = device.gatt.connected ? device.gatt : await device.gatt.connect();
            const service = await server.getPrimaryService(0x180c);
            this.tx = await service.getCharacteristic(0x150a);
            this.rx = await service.getCharacteristic(0x150b);
            this.rx.addEventListener('characteristicvaluechanged', this.changed);
            await this.rx.startNotifications();
            if (!this.device || !server.connected) throw Error('連線中斷');
            await this.reset();
        } catch (error) {
            this.close();
            throw error;
        }
    }

    close() {
        this.rx?.removeEventListener('characteristicvaluechanged', this.changed);
        this.device?.removeEventListener('gattserverdisconnected', this.lost);
        if (this.device?.gatt.connected) this.device.gatt.disconnect();
        this.device = this.tx = this.rx = null;
        this.pending = null;
        this.actual = [0, 0];
    }

    report(view) {
        if (view.byteLength < 4 || view.getUint8(0) !== 0xb1) return;
        const seq = view.getUint8(1);
        const values = [view.getUint8(2), view.getUint8(3)];
        if (values.some(v => v > 200)) return;
        // Never replay a requested setting over a physical adjustment.
        if (seq && seq !== this.pending?.seq) return;
        this.actual = values;
        if (seq) this.pending = null;
        this.onState(values, !seq);
    }

    async write(data) {
        if (this.inFlight || !this.tx) throw Error('藍牙尚未就緒');
        const tx = this.tx;
        const task = tx.properties.write ? tx.writeValueWithResponse(data)
            : tx.writeValueWithoutResponse(data);
        let timer;
        this.inFlight = Promise.race([task, new Promise((_, reject) => {
            timer = setTimeout(() => reject(Error('藍牙寫入逾時')), 1000);
        })]);
        try {
            await this.inFlight;
        } finally {
            clearTimeout(timer);
            this.inFlight = null;
        }
    }

    async reset() {
        // Stop overrides an outstanding request. Never queue an old pulse after it.
        this.pending = null;
        const active = this.tx;
        if (this.inFlight) await this.inFlight;
        if (!active || active !== this.tx) throw Error('藍牙工作階段已結束');
        const zero = new Uint8Array(20);
        zero.set([0xb0, 0x0f]);
        zero.fill(10, 4, 8);
        zero.fill(10, 12, 16);
        await this.write(zero);
        this.actual = [0, 0];
    }

    async send(wave, requested) {
        if (!/^[a-f0-9]{16}$/i.test(wave) || requested.length !== 2 ||
            requested.some(v => !Number.isInteger(v) || v < 0 || v > 200)) throw Error('資料無效');
        const bytes = Uint8Array.from(wave.match(/../g), x => parseInt(x, 16));
        if (bytes.some((v, i) => i < 4 ? v < 10 || v > 240 : v > 100)) throw Error('波形無效');
        const frame = new Uint8Array(20);
        frame[0] = 0xb0;
        frame.set(bytes, 4);
        frame.set(bytes, 12);
        if (this.pending) {
            if (performance.now() - this.pending.time > 1000) throw Error('未收到 B1 回應');
        } else if (requested.some((v, i) => v !== this.actual[i])) {
            this.seq = this.seq % 15 + 1;
            this.pending = { seq: this.seq, time: performance.now() };
            frame[1] = (this.seq << 4) | 15;
            frame.set(requested, 2);
        }
        await this.write(frame);
    }
}
