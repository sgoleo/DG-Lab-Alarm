'use strict';

class Alarm {
    constructor(ring, stop, clock = globalThis) {
        this.ring = ring;
        this.stop = stop;
        this.clock = clock;
    }

    schedule(time, now = new Date()) {
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw Error('請選擇時間');
        this.cancel();
        const next = new Date(now);
        const [hours, minutes] = time.split(':').map(Number);
        next.setHours(hours, minutes, 0, 0);
        if (next <= now) next.setDate(next.getDate() + 1);
        this.reminder = this.clock.setTimeout(() => {
            this.reminder = null;
            this.ring();
        }, next - now);
        return next;
    }

    startTimed() {
        this.cancel();
        this.end = this.clock.setTimeout(() => this.stop(), 10000);
    }

    cancel() {
        this.clock.clearTimeout(this.reminder);
        this.clock.clearTimeout(this.end);
        this.reminder = this.end = null;
    }
}
