import { Vehicle, type VehicleControls } from '../src/physics/vehicle';
import { FORMULA_CAR } from '../src/vehicles/formulaCar';

export const DT = 1 / 120;

export const controls = (c: Partial<VehicleControls> = {}): VehicleControls => ({
  throttle: 0,
  brake: 0,
  steer: 0,
  shiftUp: false,
  shiftDown: false,
  ...c,
});

export function newCar(speed = 0): Vehicle {
  const v = new Vehicle(FORMULA_CAR);
  v.reset(0, 0, 0, speed);
  return v;
}

/** Run `seconds` of simulation; `fn(t)` returns the controls for time t. Calls `probe` after each step. */
export function run(
  v: Vehicle,
  seconds: number,
  fn: (t: number) => VehicleControls,
  probe?: (t: number) => void,
): void {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    const t = i * DT;
    v.step(fn(t), DT);
    probe?.(t);
  }
}

import { Wallet, START_MONEY, makeProperty, type StorageLike } from '../src/watch/save';

/** A wallet in the state every player used to start in: $500, a studio they live in, and a bed and sofa in the stash. */
export function oldWallet(storage: StorageLike): Wallet {
  const w = new Wallet(storage);
  w.data.money = START_MONEY;
  w.data.props = [makeProperty(1, 'studio')];
  w.data.residence = 1;
  w.data.here = 1;
  w.data.nextPid = 2;
  w.data.stash = { bed: 1, sofa: 1 };
  return w;
}
