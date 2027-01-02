'use strict';
// GeoJSON: features, points and the box they lie in ([west, south, east, north]).
const { num, clip } = require('../util');

const TYPES = new Set(['FeatureCollection', 'Feature', 'Point', 'MultiPoint', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon', 'GeometryCollection']);
const isGeo = (j) => j && typeof j === 'object' && !Array.isArray(j) && TYPES.has(j.type) && (j.type !== 'Feature' || 'geometry' in j) && (j.type !== 'FeatureCollection' || Array.isArray(j.features));

module.exports = {
    kind: 'geo',
    sniff: (p) => (p.textHead() !== null && isGeo(p.json()) ? 0.95 : 0),
    read(p, ctx) {
        const j = p.json();
        if (!isGeo(j)) return null;
        let points = 0, w = Infinity, s = Infinity, e = -Infinity, n = -Infinity, features = 0, k = 0;
        const kinds = new Map();
        const stack = [j];
        while (stack.length) {
            const x = stack.pop();
            if (Array.isArray(x)) {
                if (x.length >= 2 && typeof x[0] === 'number' && typeof x[1] === 'number') {
                    points++;
                    if (x[0] < w) w = x[0]; if (x[0] > e) e = x[0]; if (x[1] < s) s = x[1]; if (x[1] > n) n = x[1];
                } else for (const y of x) stack.push(y);
            } else if (x && typeof x === 'object') {
                if (x.type === 'Feature') features++;
                if (TYPES.has(x.type) && x.type !== 'Feature' && x.type !== 'FeatureCollection') kinds.set(x.type, (kinds.get(x.type) || 0) + 1);
                if (x.features) stack.push(x.features);
                if (x.geometry) stack.push(x.geometry);
                if (x.geometries) stack.push(x.geometries);
                if (x.coordinates) stack.push(x.coordinates);
            }
            if ((++k & 16383) === 0 && ctx.late()) break;
        }
        const bounds = points ? [w, s, e, n] : null;
        const shapes = [...kinds.entries()].sort((a, b) => b[1] - a[1]).map(([t, c]) => `${num(c)} ${t}`).join(', ');
        return { kind: 'geo', mime: 'application/geo+json', title: typeof j.name === 'string' ? clip(j.name, 200) : null,
            geo: { points, bounds },
            findings: require('../findings').inText(p.text(), ctx.late),
            facts: [{ label: 'Features', value: num(features) }, { label: 'Points', value: num(points) }, shapes ? { label: 'Shapes', value: clip(shapes, 120) } : null,
                bounds ? { label: 'Area', value: bounds.map((v) => Math.round(v * 1000) / 1000).join(', ') } : null].filter(Boolean),
            text: `Map data: ${num(features)} features, ${num(points)} points${shapes ? ` (${shapes})` : ''}.` };
    },
};
