// Share of a route under each terrain flag, for the route checks.
export const terrainFlagsText = ({ samples }) => ['above', 'drop', 'ridge'].map((k) => `${k} ${Math.round((100 * samples.filter((s) => s[k]).length) / samples.length)}%`).join(', ');
