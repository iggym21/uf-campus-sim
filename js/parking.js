// Parking zones as UF Transportation and Parking Services names them, and which ones each
// student permit allows (taps.ufl.edu). The sign at the lot always has the final word.
export const ZONES = {
  orange: { n: 'Orange decal', c: '#ee7623' }, blue: { n: 'Blue decal', c: '#2f6fd0' }, orangeblue: { n: 'Orange or Blue decal', c: '#8a6fae' },
  green: { n: 'Green decal', c: '#2f9e44' }, red1: { n: 'Red 1 decal', c: '#c92a2a' }, red: { n: 'All Red decals', c: '#f03e3e' },
  brown2: { n: 'Brown 2 decal', c: '#8d5524' }, brown3: { n: 'Brown 3 decal', c: '#a9744f' }, greenbrown: { n: 'Green or Brown decal', c: '#6f7d32' },
  any: { n: 'Any UF permit', c: '#0f9f8f' }, anyx: { n: 'Any UF permit, with limits on the signs', c: '#57b8ad' },
  gold: { n: 'Gold decal', c: '#d4a017' }, staff: { n: 'Staff decals', c: '#a78b6c' }, medres: { n: 'Medical resident decal', c: '#b06ab3' }, carpool: { n: 'Carpool decal', c: '#7a9e3f' },
  visitor: { n: 'Visitor or pay parking', c: '#7950f2' }, reserved: { n: 'Reserved', c: '#6b7280' }, service: { n: 'Service vehicles', c: '#9aa1ab' },
};

export const PERMITS = [
  { id: 'visitor', n: 'No permit (visitor)', zones: ['visitor'], who: 'Pay lots and garages. Check the price and the hours on the sign.' },
  { id: 'pnr', n: 'Park & Ride', zones: ['any', 'anyx'], who: 'Undergraduates who live off campus. Park in an Any Permit lot and take the bus or walk.' },
  { id: 'green', n: 'Green', zones: ['green', 'greenbrown', 'any', 'anyx'], who: 'Graduate and professional students who live off campus.' },
  { id: 'red1', n: 'Red 1', zones: ['red1', 'red', 'any', 'anyx'], who: 'Residence hall students with 50 or more credits.' },
  { id: 'red3', n: 'Red 3', zones: ['red', 'any', 'anyx'], who: 'Residence hall students with fewer than 50 credits.' },
  { id: 'brown2', n: 'Brown 2', zones: ['brown2', 'greenbrown', 'any', 'anyx'], who: 'Residents of Corry, Maguire and University Village.' },
  { id: 'brown3', n: 'Brown 3', zones: ['brown3', 'any', 'anyx'], who: 'Residents of Diamond Village.' },
  { id: 'all', n: 'Show every zone', zones: null, who: 'Faculty and staff decals, reserved and service areas are included.' },
];
