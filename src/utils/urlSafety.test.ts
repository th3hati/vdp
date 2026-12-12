import { describe, expect, it } from 'vitest';
import {
  buildSafeBannerStyle,
  hasValidGifSignature,
  isSafeCssGradient,
  sanitizeBannerOrImageValue,
  sanitizeDirectPlaybackUrl,
  sanitizeUserImageUrl,
} from './urlSafety';
import { buildDemoQwertyFriends } from './demoProfile';
// @ts-ignore
import { getClientIp, rejectDisallowedOrigin } from '../../server/httpSecurity.js';

describe('urlSafety sanitizers', () => {
  it('blocks javascript:, data:text/html, and insecure http:// in user image URLs', () => {
    expect(sanitizeUserImageUrl('javascript:alert(1)')).toBe('');
    expect(sanitizeUserImageUrl('data:text/html;base64,PHNjcmlwdD4=')).toBe('');
    expect(sanitizeUserImageUrl('http://evil-tracker.example.com/pixel.png')).toBe('');
    expect(sanitizeUserImageUrl('https://images.unsplash.com/photo.jpg')).toBe(
      'https://images.unsplash.com/photo.jpg'
    );
    expect(sanitizeUserImageUrl('vdp-media://avatar?v=123&n=2')).toBe(
      'vdp-media://avatar?v=123&n=2'
    );
    expect(sanitizeUserImageUrl('data:image/gif;base64,R0lGODlhAQABAAAAACw=')).toBe(
      'data:image/gif;base64,R0lGODlhAQABAAAAACw='
    );
    expect(sanitizeUserImageUrl('data:image/gif;name=avatar.gif;base64,R0lGODlhAQABAAAAACw=')).toBe(
      'data:image/gif;name=avatar.gif;base64,R0lGODlhAQABAAAAACw='
    );
  });

  it('prevents CSS injection via linear-gradient url() or quotes in banner styles', () => {
    expect(isSafeCssGradient('linear-gradient(135deg, #423107 0%, #16161a 100%)')).toBe(true);
    expect(
      isSafeCssGradient('linear-gradient(135deg, #000 0%, #111 100%), url("https://evil/ip")')
    ).toBe(false);
    expect(sanitizeBannerOrImageValue('linear-gradient(#000,#111); background:url(x)')).toBe('');

    const style = buildSafeBannerStyle(
      'https://example.com/a"b)c.jpg',
      'linear-gradient(135deg, #423107 0%, #16161a 100%)'
    );
    expect(String(style.backgroundImage)).not.toContain('a"b)c');
  });

  it('validates direct ?url= playback schemes and GIF magic bytes', () => {
    expect(sanitizeDirectPlaybackUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeDirectPlaybackUrl('data:video/mp4;base64,AAAA')).toBeNull();
    expect(sanitizeDirectPlaybackUrl('https://cdn.example.com/video.mp4')).toBe(
      'https://cdn.example.com/video.mp4'
    );

    expect(hasValidGifSignature('data:image/gif;base64,R0lGODlhAQABAAAAACw=')).toBe(true);
    expect(hasValidGifSignature('data:image/gif;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==')).toBe(
      false
    );
  });

  it('allows safe gradient preset SVG avatars including smallter while rejecting SVG scripts', () => {
    const friends = buildDemoQwertyFriends();
    const smallter = friends.find((f) => f.uid === 'demo-friend-smallter');
    expect(smallter?.profile?.photoURL).toBeTruthy();
    expect(sanitizeUserImageUrl(smallter?.profile?.photoURL)).toBe(smallter?.profile?.photoURL);
    expect(
      sanitizeUserImageUrl(
        'data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3Cscript%3Ealert(1)%3C%2Fscript%3E%3C%2Fsvg%3E'
      )
    ).toBe('');
  });
});

describe('httpSecurity IP spoofing & Origin enforcement', () => {
  it('ignores spoofed CF-Connecting-IP and client-prepended X-Forwarded-For', () => {
    const spoofedDirect = {
      headers: {
        'cf-connecting-ip': '1.2.3.4',
        'x-forwarded-for': '5.6.7.8',
      },
      socket: { remoteAddress: '203.0.113.50' },
    };
    expect(getClientIp(spoofedDirect)).toBe('203.0.113.50');

    const behindCaddyDocker = {
      headers: {
        'cf-connecting-ip': '1.2.3.4',
        'x-forwarded-for': '9.9.9.9, 198.51.100.77',
      },
      socket: { remoteAddress: '::ffff:172.18.0.3' },
    };
    expect(getClientIp(behindCaddyDocker)).toBe('198.51.100.77');
  });

  it('rejects disallowed Origin headers with 403', () => {
    let status = 200;
    const headers: Record<string, string> = {};
    const res = {
      setHeader(k: string, v: string) {
        headers[k.toLowerCase()] = v;
      },
      writeHead(code: number) {
        status = code;
      },
      end() {},
    };
    const blocked = rejectDisallowedOrigin(
      { headers: { origin: 'https://attacker.example' } },
      res
    );
    expect(blocked).toBe(true);
    expect(status).toBe(403);
  });
});
