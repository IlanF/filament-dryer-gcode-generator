export default function() {
    return {
        get available_presets() {
            return {
                pla: {label: 'PLA', temp: 45, time: 4},
                petg: {label: 'PETG', temp: 55, time: 6},
                abs: {label: 'ABS/ASA/HIPS', temp: 70, time: 6},
                tpu: {label: 'TPU/TPE', temp: 40, time: 8},
                nylon: {label: 'Nylon', temp: 70, time: 12},
                pp: {label: 'PC/CF-filled', temp: 80, time: 8},
            }
        },
        preset: this.$persist("pla"),
        park_pos_x: this.$persist(0),
        park_pos_y: this.$persist(0),
        park_pos_z: this.$persist(20),
        temp: this.$persist(45),
        time: this.$persist(6),
        chamber: this.$persist(false),

        init() {
            this.$watch('preset', (preset) => {
                if(this.available_presets[preset]) {
                    const {temp, time} = this.available_presets[preset];
                    this.temp = temp;
                    this.time = time;
                }
            })
        },

        get output() {
            var out = `; Filament Drying GCODE
; ${this.temp}℃ for ${this.time} hours
;
; SAFETY:
; - Stay nearby and ensure good ventilation. Do not run unattended.
; - Dry spools placed on the bed: use a heat-safe stand/spacers so the spool core doesn't contact the bed directly.
; - You are responsible for ensuring these temperatures are safe for your hardware and environment.
;
; DISCLAIMER:
; This G-code is provided AS-IS for experimental use only.
; Use at your own risk — the author assumes NO responsibility
; for damage, malfunction, fire, or injury resulting from its use.
; Always monitor your printer and verify all temperatures are safe.

G21 ;metric values
G90 ;Absolute positioning mode
G28 ;Home
G1 Z${this.park_pos_z} F1200 ; lift Z to 20mm
G1 X${this.park_pos_x} Y${this.park_pos_y} F6000 ; park to a corner
M105 S0 ; hotend off
`;

            if(this.chamber) {
                out += `M140 S0 ; bed off
M141 S${this.temp} ; set chamber temp
M191 S${this.temp} ; wait for chamber temp
M106 S128 ; moderate fan to circulate air

`
            } else {
                out += `M140 S${this.temp} ; set bed temp
M190 S${this.temp} ; wait for bed temp

`
            }

            
            const wait_time = 30;
            const loops = Math.floor(this.time * 3600 / wait_time);

            out += `M117 Drying... 0% ${new Date((this.time * 3600) * 1000).toISOString().slice(11, 19)} Remaining
        `

            for (let i = 1; i <= loops; i++) {
                const elapsed_time = i * wait_time;
                const remaining_time = new Date(((this.time * 3600) - elapsed_time) * 1000).toISOString().slice(11, 19);
                const percent = Math.round(100 * (i / loops));

                out += `G4 S${wait_time}
M117 Drying... ${percent}% ${remaining_time} Remaining
`
            }

            out += `

M104 S0 ; hotend off
M140 S0 ; bed off
`;

            if(this.chamber) {
                out += `M141 S0 ; chamber off
M106 S0 ; fan off
`;
            }

            out += `M84 ; disable motors
M117 Drying complete!`
            return out;
        },
    }
}
