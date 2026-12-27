import { describe, expect, it } from 'vitest';
import { mergeCredits, parseAttribution } from './attributionCredits.js';

const osm = 'https://www.openstreetmap.org/copyright';

describe('parseAttribution()', () => {
  it('should take text without links as one credit', () => {
    expect(parseAttribution('Source: Esri, Maxar &amp; others')).toEqual([
      { label: 'Source: Esri, Maxar & others' },
    ]);
    expect(parseAttribution('')).toEqual([]);
    expect(parseAttribution(' , ')).toEqual([]);
  });

  it('should read links with the text about them', () => {
    // As OpenFreeMap has it
    expect(
      parseAttribution(
        `<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank">&copy; OpenMapTiles</a> Data from <a href="${osm}" target="_blank">OpenStreetMap</a>`
      )
    ).toEqual([
      { label: 'OpenFreeMap', href: 'https://openfreemap.org' },
      { label: '© OpenMapTiles', href: 'https://www.openmaptiles.org/' },
      { label: 'OpenStreetMap', href: osm },
    ]);
    // CARTO, with and without a separator
    for (const separator of [', ', ' ']) {
      expect(
        parseAttribution(
          `&#169; <a href='${osm}'>OpenStreetMap</a> contributors${separator}&copy; <a href=https://carto.com/about-carto/>CARTO</a>`
        )
      ).toEqual([
        { label: '© OpenStreetMap contributors', href: osm },
        { label: '© CARTO', href: 'https://carto.com/about-carto/' },
      ]);
    }
  });

  it('should leave out words joining links, but not those it starts with', () => {
    // OpenTopoMap, as it's often given
    expect(
      parseAttribution(
        `Map data: &copy; <a href="${osm}">OpenStreetMap</a> contributors, <a href="https://srtm.org">SRTM</a> | Map style: &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (<a href="https://cc.org">CC-BY-SA</a>)`
      ).map(({ label }) => label)
    ).toEqual(['Map data: © OpenStreetMap contributors', 'SRTM', '© OpenTopoMap', '(CC-BY-SA)']);
    expect(parseAttribution('Data: <a href="https://usgs.gov">USGS</a>')[0].label).toBe(
      'Data: USGS'
    );
  });

  it('should keep only text, and links to web pages', () => {
    expect(
      parseAttribution(
        '<img src=x onerror="alert(1)"><a data-href="https://a.com" href="javascript:alert(1)"><b>Tiles</b></a><script>x</script>'
      )
    ).toEqual([{ label: 'Tilesx', href: undefined }]);
    expect(parseAttribution('<a href="java&#115;cript:alert(1)">Tiles</a>')[0].href).toBe(
      undefined
    );
  });
});

describe('mergeCredits()', () => {
  it('should list each once, by its link or else its label', () => {
    expect(
      mergeCredits([
        `<a href="${osm}">© OpenStreetMap contributors</a>`,
        { label: 'OpenStreetMap', href: 'http://openstreetmap.org/copyright/' },
        { label: 'USGS' },
        'usgs',
      ])
    ).toEqual([{ label: '© OpenStreetMap contributors', href: osm }, { label: 'USGS' }]);
  });
});
