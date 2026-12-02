/**
 * Anti-stall pressure for bots after the human is out. Bots play normally for 30 s; if nobody dealt damage in that time
 * they switch to "hunt" (walk straight at each other, fighting on the way). Damage hands control back to normal logic
 * with a shorter timer (20 s, then 10 s); after that third reset the fight is all-out for good.
 */
export type PressureMode = 'normal' | 'hunt' | 'allout';
export class FightPressure {
  private readonly stages = [30, 20, 10];
  private stage = 0; private t = 0; mode: PressureMode = 'normal';
  reset() { this.stage = 0; this.t = 0; this.mode = 'normal'; }
  /** Call every step while the human is dead; pass whether any damage was dealt this step. */
  update(dt: number, damaged: boolean): PressureMode {
    if (this.mode === 'allout') return this.mode;
    if (damaged) {
      this.t = 0;                                                  // any damage while bots fight normally just restarts the clock
      if (this.mode === 'hunt') { this.stage++; this.mode = this.stage >= this.stages.length ? 'allout' : 'normal'; }   // damage during a hunt: shorter timer next time
      return this.mode;
    }
    if (this.mode === 'normal') { this.t += dt; if (this.t >= this.stages[Math.min(this.stage, this.stages.length - 1)]) this.mode = 'hunt'; }
    return this.mode;
  }
}
