import { describe, expect, it } from 'vitest'
import { bibcodeReference, decodeEntities, htmlLinkReference } from '../../src/v1/envelope.ts'

const ARCHIVE = 'https://exoplanetarchive.ipac.caltech.edu/'

describe('references', () => {
  it('reads an archive link: bibcode decoded, URL kept as published, label decoded', () => {
    const html = '<a refstr=SU_AMP_AACUTE_REZ href=https://ui.adsabs.harvard.edu/abs/2010A%26A...520A..65B/abstract '
      + 'target=ref>Su&aacute;rez Mascare&ntilde;o et al. 2025</a>'
    expect(htmlLinkReference(html, ARCHIVE)).toEqual({
      bibcode: '2010A&A...520A..65B',
      label: 'Suárez Mascareño et al. 2025',
      url: 'https://ui.adsabs.harvard.edu/abs/2010A%26A...520A..65B/abstract',
    })
  })

  it('resolves a link relative to the archive site', () => {
    expect(htmlLinkReference('<a href=/docs/pscp_calc.html>Calculated Value</a>', ARCHIVE)).toEqual({
      label: 'Calculated Value',
      url: 'https://exoplanetarchive.ipac.caltech.edu/docs/pscp_calc.html',
    })
  })

  it('links only to web addresses, whatever a catalog writes', () => {
    for (const href of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'file:///etc/hosts']) {
      expect(htmlLinkReference(`<a href=${href}>Smith et al.</a>`, ARCHIVE), href).toEqual({ label: 'Smith et al.' })
    }
  })

  it('returns nothing for an empty link', () => {
    expect(htmlLinkReference('', ARCHIVE)).toBeUndefined()
    expect(htmlLinkReference(null, ARCHIVE)).toBeUndefined()
  })

  it('builds an ADS link from a bibcode', () => {
    expect(bibcodeReference(' 2016Natur.536..437A ')).toEqual({
      bibcode: '2016Natur.536..437A',
      url: 'https://ui.adsabs.harvard.edu/abs/2016Natur.536..437A',
    })
    expect(bibcodeReference('2025A&A...700A..11M')?.url).toBe('https://ui.adsabs.harvard.edu/abs/2025A%26A...700A..11M')
    expect(bibcodeReference('  ')).toBeUndefined()
  })

  it('reads a bibcode of dots, or a year and dots, as JMDC writes for old publications, as none', () => {
    expect(bibcodeReference('...................')).toBeUndefined()
    expect(bibcodeReference('1931...............')).toBeUndefined()
    expect(bibcodeReference('2020yCat.1350....0G')?.bibcode).toBe('2020yCat.1350....0G')
  })

  it('decodes HTML entities in citations', () => {
    expect(decodeEntities('Su&aacute;rez &amp; &#233;&#x00E9; &uuml;')).toBe('Suárez & éé ü')
    expect(decodeEntities('&unknown;')).toBe('&unknown;')
  })
})
