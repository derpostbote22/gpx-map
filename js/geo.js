/** Parses the simplified GPX files served from the data repo. */
export function parseGpx(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Invalid GPX');

  const nodes = doc.getElementsByTagName('trkpt').length
    ? doc.getElementsByTagName('trkpt')
    : doc.getElementsByTagName('rtept');

  const points = [];
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const lat = parseFloat(node.getAttribute('lat'));
    const lon = parseFloat(node.getAttribute('lon'));
    if (!isFinite(lat) || !isFinite(lon)) continue;
    points.push([lat, lon]);
  }
  return points;
}
