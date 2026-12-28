// Finishes the built page. Runs after every `npm run build` (the "postbuild" script in package.json):
// - Puts a short version of the review list into index.html, so the tier list shows as soon as the
//   page's code runs, without waiting for places.json (src/lib/places.js reads it)
// - Dates the sitemap by the newest review, so search engines know when to come back
const fs = require('fs');
const path = require('path');

// Only what the list shows. Notes, addresses, exact locations, and dates stay out, so they aren't in
// the page's HTML for search engines to copy; the full reviews come from places.json. The order the
// reviews came in stands in for their dates, and whole degrees for their locations
function shortList(places) {
  const dates = [...new Set(places.map((place) => place.reviewed || ''))].sort();
  return places.map((place) => ({
    id: place.id,
    name: place.name,
    tier: place.tier,
    ordered: place.ordered,
    city: place.city,
    thumbPath: place.thumbPath || place.imagePath,
    lat: place.lat == null ? null : Math.round(place.lat),
    lng: place.lng == null ? null : Math.round(place.lng),
    reviewed: String(dates.indexOf(place.reviewed || '')).padStart(5, '0'),
    // A regrade shows on the list, and earlier visits' names keep links the same
    ...(place.was && { was: place.was }),
    ...(place.earlier && { earlier: place.earlier.map(({ id, name }) => ({ id, name })) }),
  }));
}

function addList(html, places) {
  if (!places.length) return html;
  // "<" is escaped so that nothing Isa types can end the script tag early
  const json = JSON.stringify(shortList(places)).replace(/</g, '\\u003c');
  const root = '<div id="root"></div>';
  if (!html.includes(root)) throw new Error(`index.html has no ${root} to put the list after`);
  return html.replace(root, () => `${root}<script type="application/json" id="places-list">${json}</script>`);
}

function dateSitemap(xml, places) {
  const newest = places.map((place) => place.reviewed || '').sort().pop();
  return newest ? xml.replace(/<lastmod>.*?<\/lastmod>/, `<lastmod>${newest}</lastmod>`) : xml;
}

function main() {
  const build = path.join(__dirname, '..', 'build');
  const places = JSON.parse(fs.readFileSync(path.join(build, 'data', 'places.json'), 'utf8'));
  const edit = (file, change) => {
    const full = path.join(build, file);
    fs.writeFileSync(full, change(fs.readFileSync(full, 'utf8'), places));
  };
  edit('index.html', addList);
  edit('sitemap.xml', dateSitemap);
  console.log(`Page prepared: ${places.length} reviews listed in index.html`);
}

if (require.main === module) main();

module.exports = { shortList, addList, dateSitemap };
