const colors = {
  ground: '#FFFFFF',
  ink: '#0E1B3D',
  softInk: '#4A5572',
  line: '#D3D9E5',
  /** Keeps white marks readable on a bright camera picture. */
  shade: 'rgba(14, 27, 61, 0.45)',
  /** Only for the product tag, and the light on that product in the camera picture. */
  label: '#FFD400',
  removal: '#C4161C',
  paid: '#0B7A3E',
} as const;

export { colors };
