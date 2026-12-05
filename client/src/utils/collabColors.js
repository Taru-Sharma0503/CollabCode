// Collaborator identity colours. Mid-tone hues tuned for the graphite ground:
// each reads clearly as a cursor on #0F0F0D and carries dark ink text on top.
export const COLLAB_COLORS = [
  '#7FB2E5', // sky
  '#7BC47F', // sage
  '#E5806F', // coral
  '#C59BE0', // lilac
  '#5FC2B4', // teal
  '#E58FB5', // rose
  '#D9A066', // tan
  '#A7B86A'  // moss
];

export const COLLAB_INK = '#141412';

export function getCollaboratorColor(userId = '') {
  let hash = 0;
  const id = String(userId || '');
  for (let i = 0; i < id.length; i++) {
    hash = (hash << 5) - hash + id.charCodeAt(i);
    hash |= 0;
  }
  return COLLAB_COLORS[Math.abs(hash) % COLLAB_COLORS.length];
}
