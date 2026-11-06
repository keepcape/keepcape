import { describe, expect, it } from 'vitest'
import { generateSecMsGecV2 } from '@/services/tts/engines/EdgeTTS/browser-drm'
import { SEC_MS_GEC_VERSION } from '@/services/tts/engines/EdgeTTS/constants'

describe('Sec-MS-GEC v2', () => {
    it('matches the token captured from Edge for the 2026-10-13T10:40:00Z window', () => {
        expect(generateSecMsGecV2(1791888000)).toBe(
            '492D7694A183A45E-56E821F95D4579C5B7C7E33DC7303FF379EC36D510213555BBBB9EB17EF15876',
        )
    })

    it('declares the v2 token format', () => {
        expect(SEC_MS_GEC_VERSION.startsWith('2-')).toBe(true)
    })
})
