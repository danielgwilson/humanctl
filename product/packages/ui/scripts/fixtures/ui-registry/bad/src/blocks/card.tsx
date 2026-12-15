// Imports a package the fixture does not declare, and a file no item owns.
import leftPad from 'left-pad';
import { label } from '../lib/nothing';

export function Card() {
  return <article>{leftPad(label, 4)}</article>;
}
