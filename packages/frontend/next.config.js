import path from 'node:path';
import { fileURLToPath } from 'node:url';

const isE2ECoverage = process.env.E2E_COVERAGE === 'true';
const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  output: 'standalone',
  outputFileTracingRoot: workspaceRoot,
  transpilePackages: ['@skyblur/shared'],
  reactStrictMode: true,
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'backet.skyblur.uk',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'cdn.bsky.app',
        pathname: '/**',
      },
    ],
  },
  allowedDevOrigins: ['dev.skyblur.uk'],
  turbopack: {
    root: workspaceRoot,
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
        ],
      },
      // OpenNext は next.config のヘッダーを Route Handler のレスポンスより優先するため、
      // atpassport の boarding_token を含む遷移で Referer を漏らさないよう明示する。
      {
        source: '/api/oauth/atpassport',
        headers: [
          {
            key: 'Referrer-Policy',
            value: 'no-referrer',
          },
        ],
      },
      {
        source: '/api/oauth/atpassport/:path*',
        headers: [
          {
            key: 'Referrer-Policy',
            value: 'no-referrer',
          },
        ],
      },
    ];
  },
  ...(isE2ECoverage
    ? {
        webpack: (config, { isServer }) => {
          if (!isServer) {
            config.module.rules.push({
              test: /\.[jt]sx?$/,
              include: [
                path.resolve(process.cwd(), 'src', 'app'),
                path.resolve(process.cwd(), 'src', 'components'),
              ],
              exclude: [
                /src\/lexicon/,
                /src\/types/,
                /__test__/,
                /\.(test|spec)\.[jt]sx?$/,
              ],
              use: {
                loader: 'babel-loader',
                options: {
                  babelrc: false,
                  configFile: false,
                  presets: ['next/babel'],
                  plugins: [
                    [
                      'istanbul',
                      {
                        cwd: process.cwd(),
                        extension: ['.ts', '.tsx'],
                      },
                    ],
                  ],
                  cacheDirectory: true,
                },
              },
            });
          }

          return config;
        },
      }
    : {}),
};

export default nextConfig;
