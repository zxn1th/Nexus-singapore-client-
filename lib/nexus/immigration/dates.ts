// The consultancy's day boundary is Singapore midnight, independent of host timezone.
export const singaporeDay = (time = Date.now()) =>
  new Date(time + 8 * 3600000).toISOString().slice(0, 10);
export const expired = (date?: string | null) => !!date && date < singaporeDay();
