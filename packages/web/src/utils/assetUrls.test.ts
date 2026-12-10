import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { uploadUrl } from './assetUrls';
import { Avatar } from '../components/ui/Avatar';

describe('uploadUrl', () => {
  it('returns null for empty values', () => {
    expect(uploadUrl(null)).toBeNull();
    expect(uploadUrl(undefined)).toBeNull();
    expect(uploadUrl('')).toBeNull();
  });

  it('prefixes bare upload filenames with /api/uploads/', () => {
    expect(uploadUrl('avatar-123.webp')).toBe('/api/uploads/avatar-123.webp');
    expect(uploadUrl('avatars/u1.png')).toBe('/api/uploads/avatars/u1.png');
  });

  it('preserves absolute paths and full URLs', () => {
    expect(uploadUrl('/api/uploads/avatar-123.webp')).toBe('/api/uploads/avatar-123.webp');
    expect(uploadUrl('https://cdn.example.com/a.webp')).toBe('https://cdn.example.com/a.webp');
    expect(uploadUrl('http://localhost:3000/a.webp')).toBe('http://localhost:3000/a.webp');
    expect(uploadUrl('data:image/png;base64,AAA')).toBe('data:image/png;base64,AAA');
    expect(uploadUrl('blob:https://example.com/1')).toBe('blob:https://example.com/1');
  });
});

describe('Avatar', () => {
  it('wraps avatar image inside a [data-avatar] container so .juno-avatar-frame > img only targets the frame SVG', () => {
    const html = renderToStaticMarkup(
      createElement(Avatar, { src: 'bekco.webp', name: 'BeKCo', size: 32 }),
    );
    expect(html.startsWith('<span data-avatar=""')).toBe(true);
    expect(html).toContain('<img src="/api/uploads/bekco.webp" alt="BeKCo"');
  });

  it('renders initials inside [data-avatar] when src is absent', () => {
    const html = renderToStaticMarkup(
      createElement(Avatar, { src: null, name: 'iki4', size: 32 }),
    );
    expect(html.startsWith('<span data-avatar=""')).toBe(true);
    expect(html).not.toContain('<img');
    expect(html).toContain('>I</span>');
  });
});
