import { describe, it, expect } from 'vitest'
import { CURRENCY_BY_COUNTRY } from './currencies'

// ISO 3166-1의 249개 + 코소보(XK)
const ISO = 'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW XK'.split(' ')

describe('CURRENCY_BY_COUNTRY', () => {
  it('남극을 뺀 모든 나라에 하나씩 있다', () => {
    expect(ISO).toHaveLength(250)
    expect(Object.keys(CURRENCY_BY_COUNTRY).sort()).toEqual(ISO.filter((c) => c !== 'AQ').sort())
  })

  it('운영 도시(12-31)의 나라별 통화와 모두 같다', () => {
    const live = 'AE:AED AR:ARS AT:EUR AU:AUD BR:BRL CA:CAD CH:CHF CL:CLP CN:CNY CO:COP CZ:CZK DE:EUR EG:EGP ES:EUR FR:EUR GB:GBP GR:EUR HK:HKD ID:IDR IL:ILS IN:INR IS:ISK IT:EUR JP:JPY KE:KES KR:KRW KZ:KZT MA:MAD MV:MVR MX:MXN MY:MYR NL:EUR NZ:NZD PE:PEN PH:PHP PT:EUR RU:RUB SA:SAR SE:SEK SG:SGD TH:THB TR:TRY TW:TWD US:USD VN:VND ZA:ZAR'
    for (const [country, currency] of live.split(' ').map((v) => v.split(':'))) expect([country, CURRENCY_BY_COUNTRY[country]]).toEqual([country, currency])
  })
})
