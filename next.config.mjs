/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // exceljs is a Node-only library, and bundling it forces Turbopack to resolve
  // every require in its graph. Its XLSX reader pulls in `unzipper`, which
  // reaches for the optional `@aws-sdk/client-s3` when a caller opens an
  // S3-hosted zip — a path this app never takes, but one that cannot be
  // resolved at build time because the SDK is not installed. Loading the
  // package with a native require leaves its dependency graph to Node.
  serverExternalPackages: ['exceljs'],
  // The import wizards cap a file at 10 MB; a Server Action body is rejected by
  // Next before the action runs when it exceeds this limit, so leave room for
  // the multipart envelope above the file itself.
  experimental: {
    serverActions: {
      bodySizeLimit: '12mb',
    },
  },
};

export default nextConfig;
