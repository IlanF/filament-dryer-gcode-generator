import {loadThumbnailFonts, renderThumbnails} from './thumbnail';

const WAIT_SECONDS = 30;
const PREVIEW_LOOPS = 6;
const LINES_PER_LOOP = 3; // G4 wait, M73 progress, M117 message

const hms = (seconds) => new Date(Math.max(0, seconds) * 1000).toISOString().slice(11, 19);

export default function() {
    return {
        get available_presets() {
            return {
                pla: {label: 'PLA', temp: 45, time: 4},
                petg: {label: 'PETG', temp: 55, time: 6},
                abs: {label: 'ABS / ASA', temp: 70, time: 6},
                tpu: {label: 'TPU / TPE', temp: 40, time: 8},
                nylon: {label: 'Nylon', temp: 70, time: 12},
                pp: {label: 'PC / CF', temp: 80, time: 8},
            }
        },
        preset: this.$persist("pla"),
        manual_park: this.$persist(false),
        park_pos_x: this.$persist(0),
        park_pos_y: this.$persist(0),
        park_pos_z: this.$persist(20),
        temp: this.$persist(45),
        time: this.$persist(4),
        chamber: this.$persist(false),
        bed_too: this.$persist(false),
        bed_temp: this.$persist(60),
        thumb_blocks: [],
        copied: false,

        init() {
            this.$watch('preset', (preset) => {
                if(this.available_presets[preset]) {
                    const {temp, time} = this.available_presets[preset];
                    this.temp = temp;
                    this.time = time;
                }
            })

            let pending;
            const refresh = () => {
                clearTimeout(pending);
                pending = setTimeout(() => this.updateThumbnails(), 50);
            };
            ['preset', 'temp', 'time'].forEach((key) => this.$watch(key, refresh));
            loadThumbnailFonts().then(() => this.updateThumbnails());
        },

        get material() {
            return this.available_presets[this.preset]?.label ?? '';
        },

        updateThumbnails() {
            const detail = this.material ? `${this.time} h · ${this.material}` : `${this.time} h`;
            this.thumb_blocks = renderThumbnails({temp: this.temp, detail});
        },

        pickPreset(preset) {
            this.preset = preset;
        },

        get filename() {
            return `filament_drying_${this.temp}c_${this.time}h.gcode`;
        },

        get sections() {
            const total = this.time * 3600;
            const loops = Math.floor(total / WAIT_SECONDS);

            const intro = [
                '; Filament Drying GCODE',
                `; ${this.temp}℃ for ${this.time} hours`,
                ';',
                '; SAFETY:',
                '; - Stay nearby and ensure good ventilation. Do not run unattended.',
                "; - Dry spools placed on the bed: use a heat-safe stand/spacers so the spool core doesn't contact the bed directly.",
                '; - Preset temperatures are general guidelines. Check the filament maker\'s recommended drying temperature,',
                ';   and make sure the spool itself can take the heat: plastic and cardboard spools can warp or soften.',
                ...(this.chamber ? [
                    '; - Chamber heating: check that your printer supports M141/M191. If the chamber cannot reach the target',
                    ';   (for example when it is warmed only by the bed), the wait for chamber temperature may never finish.',
                ] : []),
                ...(this.manual_park ? [
                    '; - Manual park position: the printer will not home or move. Make sure the nozzle, gantry and spool',
                    ';   are clear of each other before starting.',
                ] : []),
                '; - You are responsible for ensuring these temperatures are safe for your hardware and environment.',
                ';',
                '; DISCLAIMER:',
                '; This G-code is provided AS-IS for experimental use only.',
                '; Use at your own risk — the author assumes NO responsibility',
                '; for damage, malfunction, fire, or injury resulting from its use.',
                '; Always monitor your printer and verify all temperatures are safe.',
                '',
            ];

            // Printer-screen thumbnails go right after the disclaimer, near the
            // top of the file where firmware and print hosts look for them.
            const thumbs = this.thumb_blocks.flatMap((block) => block.lines);
            if(thumbs.length) thumbs.push('');

            const head = [
                // Prusa firmware warns that a file was "not sliced for input shaping"
                // unless it carries this feature check; other firmware ignores it.
                'M862.6 P"Input shaper" ; FW feature check',
                'G21 ; metric values',
                'G90 ; absolute positioning mode',
            ];

            if(this.manual_park) {
                head.push('; manual park position: no homing or axis moves');
            } else {
                head.push(
                    'G28 ; home',
                    `G1 Z${this.park_pos_z} F1200 ; lift Z`,
                    `G1 X${this.park_pos_x} Y${this.park_pos_y} F6000 ; park`,
                );
            }

            head.push('M104 S0 ; hotend off');

            if(this.chamber) {
                head.push(
                    this.bed_too ? `M140 S${this.bed_temp} ; set bed temp to warm the chamber` : 'M140 S0 ; bed off',
                    `M141 S${this.temp} ; set chamber temp`,
                    `M191 S${this.temp} ; wait for chamber temp`,
                    'M106 S128 ; moderate fan to circulate air',
                );
            } else {
                head.push(
                    `M140 S${this.temp} ; set bed temp`,
                    `M190 S${this.temp} ; wait for bed temp`,
                );
            }

            // M73 sets the progress and minutes remaining shown by the printer.
            // Without it, firmware estimates progress from the file position,
            // which the thumbnails at the top of the file throw off.
            const minutesLeft = (seconds) => Math.ceil(Math.max(0, seconds) / 60);

            head.push(
                '',
                `M73 P0 R${minutesLeft(total)} ; progress`,
                `M117 Drying... 0% ${hms(total)} Remaining`,
            );

            const body = [];
            for (let i = 1; i <= loops; i++) {
                const percent = Math.floor(100 * (i / loops)); // 100% only on the last step
                const remaining = total - i * WAIT_SECONDS;
                body.push(
                    `G4 S${WAIT_SECONDS}`,
                    `M73 P${percent} R${minutesLeft(remaining)}`,
                    `M117 Drying... ${percent}% ${hms(remaining)} Remaining`,
                );
            }

            const tail = ['', 'M104 S0 ; hotend off', 'M140 S0 ; bed off'];
            if(this.chamber) {
                tail.push('M141 S0 ; chamber off', 'M106 S0 ; fan off');
            }
            tail.push('M84 ; disable motors', 'M73 P100 R0 ; progress', 'M117 Drying complete!');

            return {intro, thumbs, head, body, tail};
        },

        get output() {
            const {intro, thumbs, head, body, tail} = this.sections;
            return [...intro, ...thumbs, ...head, ...body, ...tail].join('\n');
        },

        // Syntax-highlighted preview. The thumbnails and most of the wait loops
        // are each collapsed into a single "… N lines" row.
        get preview() {
            const {intro, thumbs, head, body, tail} = this.sections;
            const items = [];
            let n = 0;
            const add = (text) => {
                n++;
                const at = text.indexOf(';');
                items.push({key: `l${n}`, n, code: at < 0 ? text : text.slice(0, at), comment: at < 0 ? '' : text.slice(at)});
            };
            const gap = (count, label) => {
                items.push({key: `g${n}`, gap: `… ${count.toLocaleString()} ${label}`});
                n += count;
            };

            intro.forEach(add);
            if(thumbs.length) {
                gap(thumbs.length - 1, `thumbnail lines (${this.thumb_blocks.length} images)`);
                add('');
            }
            head.forEach(add);
            body.slice(0, PREVIEW_LOOPS * LINES_PER_LOOP).forEach(add);
            if(body.length > PREVIEW_LOOPS * LINES_PER_LOOP) {
                gap(body.length - PREVIEW_LOOPS * LINES_PER_LOOP, 'more progress update lines');
            }
            tail.forEach(add);
            return items;
        },

        download() {
            const url = URL.createObjectURL(new Blob([this.output], {type: 'text/plain'}));
            const link = document.createElement('a');
            link.href = url;
            link.download = this.filename;
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 0);
        },

        async copy() {
            await navigator.clipboard.writeText(this.output);
            this.copied = true;
            setTimeout(() => this.copied = false, 1500);
        },
    }
}
