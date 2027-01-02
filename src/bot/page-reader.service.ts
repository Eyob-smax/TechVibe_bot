import { Injectable, Logger } from '@nestjs/common';
import { lookup } from 'node:dns';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { type PageInfo, parsePage } from './utils/page-info.js';

const TIMEOUT_MS = 8_000;
const MAX_BYTES = 1_500_000;
const MAX_REDIRECTS = 4;

const PRIVATE = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
] as const) {
  PRIVATE.addSubnet(net, bits, 'ipv4');
}
/** Only ordinary IPv6 addresses; the rest is local or can hide an IPv4 one. */
const PUBLIC_V6 = new BlockList();
PUBLIC_V6.addSubnet('2000::', 3, 'ipv6');
const TUNNELS_V6 = new BlockList();
TUNNELS_V6.addSubnet('2001::', 32, 'ipv6');
TUNNELS_V6.addSubnet('2002::', 16, 'ipv6');

/** Whether an address is on the open internet, not on the server's own network. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !PRIVATE.check(address, 'ipv4');
  if (family !== 6) return false;
  return PUBLIC_V6.check(address, 'ipv6') && !TUNNELS_V6.check(address, 'ipv6');
}

/**
 * Checks the address that is really connected to, so a name cannot point
 * somewhere public first and to the server's own network a moment later.
 */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, '', 4);
    const safe = addresses.filter(({ address }) => isPublicAddress(address));
    if (safe.length === 0 || safe.length !== addresses.length) {
      return callback(new Error('not a public address'), '', 4);
    }
    if (options.all) callback(null, safe);
    else callback(null, safe[0].address, safe[0].family);
  });
};

/** Returns the address to open, or nothing if the bot must not go there. */
export function allowedUrl(raw: string, base?: string): URL | undefined {
  if (!URL.canParse(raw, base)) return;
  const url = new URL(raw, base);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return;
  // The usual ports only, and never with a name and password.
  if (url.port || url.username || url.password) return;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && !isPublicAddress(host)) return;
  if (!isIP(host) && !host.includes('.')) return;
  return url;
}

/** Reads pages that people send links to. */
@Injectable()
export class PageReaderService {
  private readonly logger = new Logger(PageReaderService.name);

  /** What the page says, or nothing when it cannot be read. */
  async read(link: string): Promise<PageInfo | undefined> {
    try {
      const url = allowedUrl(link);
      if (!url) return;
      if (/(?:^|\.)(?:youtube\.com|youtu\.be)$/.test(url.hostname)) {
        return await this.readVideo(link);
      }
      const { type, body } = await this.fetch(url);
      if (!/html/i.test(type)) return;
      return parsePage(body);
    } catch (error) {
      this.logger.warn(`Page not read: ${(error as Error).message}`);
      return;
    }
  }

  private async readVideo(link: string): Promise<PageInfo | undefined> {
    const { body } = await this.fetch(
      new URL(
        `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(link)}`,
      ),
    );
    const video = JSON.parse(body) as { title?: string; author_name?: string };
    if (!video.title) return;
    return {
      title: video.title,
      description: video.author_name && `By ${video.author_name}`,
    };
  }

  private async fetch(url: URL): Promise<{ type: string; body: string }> {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    let next = url;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const answer = await this.get(next, signal);
      if (!('location' in answer)) return answer;
      const target = allowedUrl(answer.location, next.href);
      if (!target) throw new Error('redirected to an address not allowed');
      next = target;
    }
    throw new Error('too many redirects');
  }

  private get(
    url: URL,
    signal: AbortSignal,
  ): Promise<{ location: string } | { type: string; body: string }> {
    const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
    return new Promise((resolve, reject) => {
      const req = request(
        url,
        {
          signal,
          lookup: publicLookup,
          headers: {
            accept: 'text/html,application/json',
            'accept-encoding': 'identity',
            'accept-language': 'en',
            'user-agent': 'Mozilla/5.0 (compatible; LinkPreviewBot/1.0)',
          },
        },
        (res) => {
          const status = res.statusCode ?? 0;
          if (status >= 300 && status < 400 && res.headers.location) {
            res.destroy();
            return resolve({ location: res.headers.location });
          }
          if (status !== 200) {
            res.destroy();
            return reject(new Error(`HTTP ${status}`));
          }
          const chunks: Buffer[] = [];
          let size = 0;
          const finish = () =>
            resolve({
              type: res.headers['content-type'] ?? '',
              body: Buffer.concat(chunks).toString('utf8'),
            });
          res.on('data', (chunk: Buffer) => {
            chunks.push(chunk);
            size += chunk.length;
            // What matters is near the top; the rest is not worth waiting for.
            if (size >= MAX_BYTES) {
              finish();
              res.destroy();
            }
          });
          res.on('end', finish);
          res.on('error', reject);
        },
      );
      req.on('error', reject);
      req.end();
    });
  }
}
